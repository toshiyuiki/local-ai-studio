"""画像の生成・生成した画像の取得と保存（23_api_image.md の「6.」、33_data_image.md）。

生成は「プロジェクト × ユーザー」に保存し、本人だけが見られる（管理者も、ほかのユーザーの生成は
見られない）。
"""

import bisect
import secrets
from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session, undefer

from app.models import GeneratedImage, ImageGeneration, User
from app.models.image import (
    GENERATION_ACTIVE_STATUSES,
    GENERATION_STATUS_CANCELED,
    GENERATION_STATUS_QUEUED,
    GENERATION_STATUS_RUNNING,
)
from app.services.audit import Actor, actor_user_id, record_audit
from app.services.auth import now

# 1人の待ち・生成中の生成の上限（すべてのプロジェクトを通して数える）
ACTIVE_GENERATIONS_MAX_COUNT = 3
# シードの最大値（省略したときは 0〜この値から乱数で決める）
SEED_MAX = 4294967295


@dataclass(frozen=True)
class GenerationLora:
    """生成で使う LoRA と強さ。"""

    name: str
    strength: float


@dataclass(frozen=True)
class GenerationParams:
    """生成の設定（API の入力の確認を通ったもの）。"""

    prompt: str
    negative_prompt: str
    model: str
    loras: Sequence[GenerationLora]
    width: int
    height: int
    sampler: str
    steps: int
    cfg: float
    seed: int | None
    batch_size: int


class ActiveGenerationsLimitError(Exception):
    """待ち・生成中の生成が上限（3 件）に達している。"""


class GenerationNotCancelableError(Exception):
    """待ち・生成中でない生成を取り消そうとした。"""


class GenerationNotDeletableError(Exception):
    """待ち・生成中の生成を削除しようとした。"""


def _select_my_generation(
    project_id: int, user_id: int, generation_id: int
) -> Select[tuple[ImageGeneration]]:
    """このプロジェクトの自分の生成で、削除していないものを選ぶ問い合わせ。"""
    return select(ImageGeneration).where(
        ImageGeneration.id == generation_id,
        ImageGeneration.project_id == project_id,
        ImageGeneration.user_id == user_id,
        ImageGeneration.deleted_at.is_(None),
    )


def list_generations(db: Session, project_id: int, user_id: int) -> Sequence[ImageGeneration]:
    """自分の生成（削除したものを除く）を、新しい順（id の大きい順）に返す。"""
    return db.scalars(
        select(ImageGeneration)
        .where(
            ImageGeneration.project_id == project_id,
            ImageGeneration.user_id == user_id,
            ImageGeneration.deleted_at.is_(None),
        )
        .order_by(ImageGeneration.id.desc())
    ).all()


def get_generation(
    db: Session, project_id: int, user_id: int, generation_id: int
) -> ImageGeneration | None:
    """このプロジェクトの自分の生成で、削除していないものを返す。なければ None。"""
    return db.scalars(_select_my_generation(project_id, user_id, generation_id)).one_or_none()


def list_image_ids(db: Session, generation_ids: Sequence[int]) -> dict[int, list[tuple[int, int]]]:
    """生成ごとの画像の (ID, 順番) を、順番の順に返す（画像の中身は読まない）。"""
    images: dict[int, list[tuple[int, int]]] = {}
    if not generation_ids:
        return images
    rows = db.execute(
        select(GeneratedImage.generation_id, GeneratedImage.id, GeneratedImage.image_index)
        .where(GeneratedImage.generation_id.in_(generation_ids))
        .order_by(GeneratedImage.generation_id, GeneratedImage.image_index)
    ).all()
    for generation_id, image_id, index in rows:
        images.setdefault(generation_id, []).append((image_id, index))
    return images


def active_generation_ids(db: Session) -> list[int]:
    """すべてのユーザーの queued・running の生成の ID を、小さい順に返す（待ちの順番の計算用）。"""
    return list(
        db.scalars(
            select(ImageGeneration.id)
            .where(ImageGeneration.status.in_(GENERATION_ACTIVE_STATUSES))
            .order_by(ImageGeneration.id)
        ).all()
    )


def queue_position(generation: ImageGeneration, active_ids: Sequence[int]) -> int | None:
    """queued の生成の、自分より先にある queued・running の生成の数。ほかの状態では None。

    active_ids は active_generation_ids で取得した、小さい順の ID。
    """
    if generation.status != GENERATION_STATUS_QUEUED:
        return None
    return bisect.bisect_left(active_ids, generation.id)


def create_generation(
    db: Session, project_id: int, actor: Actor, params: GenerationParams
) -> ImageGeneration:
    """生成を作る（queued にして待ちに入れる）。

    自分の queued・running の生成が、すべてのプロジェクトを通して上限（3 件）あるときは
    ActiveGenerationsLimitError。同じユーザーの同時の作成で上限を超えないよう、
    ユーザーの行をロックしてから数える。
    シードを省略したら、0〜4294967295 から乱数で決める。
    生成は actor のものになり、操作ログ（image.generation.create。プロンプトは入れない）を記録する。
    """
    user_id = actor_user_id(actor)
    # 外部キーの確認（生成の追加など）とはぶつからないよう、FOR NO KEY UPDATE にする
    db.execute(select(User.id).where(User.id == user_id).with_for_update(key_share=True))
    active_count = db.scalar(
        select(func.count())
        .select_from(ImageGeneration)
        .where(
            ImageGeneration.user_id == user_id,
            ImageGeneration.status.in_(GENERATION_ACTIVE_STATUSES),
        )
    )
    if active_count is not None and active_count >= ACTIVE_GENERATIONS_MAX_COUNT:
        db.rollback()
        raise ActiveGenerationsLimitError
    seed = params.seed if params.seed is not None else secrets.randbelow(SEED_MAX + 1)
    generation = ImageGeneration(
        project_id=project_id,
        user_id=user_id,
        status=GENERATION_STATUS_QUEUED,
        prompt=params.prompt,
        negative_prompt=params.negative_prompt,
        model_name=params.model,
        # 強さは小数第2位、CFG は小数第1位で丸める（33_data_image.md の列の型）
        loras=[{"name": lora.name, "strength": round(lora.strength, 2)} for lora in params.loras],
        width=params.width,
        height=params.height,
        sampler=params.sampler,
        steps=params.steps,
        cfg=Decimal(str(round(params.cfg, 1))),
        seed=seed,
        batch_size=params.batch_size,
        created_at=now(),
    )
    db.add(generation)
    # 操作ログに作った生成の ID を入れるため、先にフラッシュする
    db.flush()
    record_audit(
        db,
        actor,
        "image.generation.create",
        project_id=project_id,
        target_type="image_generation",
        target_id=generation.id,
        detail={
            "model": params.model,
            "loras": [lora.name for lora in params.loras],
            "batch_size": params.batch_size,
        },
    )
    db.commit()
    return generation


def _lock_my_generation(
    db: Session, project_id: int, user_id: int, generation_id: int
) -> ImageGeneration | None:
    """このプロジェクトの自分の削除していない生成の行を、ロックして返す。なければ None。"""
    return db.scalars(
        _select_my_generation(project_id, user_id, generation_id).with_for_update()
    ).one_or_none()


@dataclass(frozen=True)
class CanceledGeneration:
    """生成を取り消した結果。"""

    generation: ImageGeneration
    # ComfyUI に取り消しを送る prompt_id（running で、ComfyUI に送ったあとのときだけ）
    comfyui_prompt_id: str | None


def cancel_generation(
    db: Session, project_id: int, actor: Actor, generation_id: int
) -> CanceledGeneration | None:
    """生成を取り消す（canceled にして finished_at を入れる）。生成がなければ None。

    作業者が完了を保存するのとぶつからないよう、生成の行をロックしてから状態を変える。
    queued・running でなければ GenerationNotCancelableError。
    """
    generation = _lock_my_generation(db, project_id, actor_user_id(actor), generation_id)
    if generation is None:
        db.rollback()
        return None
    if generation.status not in GENERATION_ACTIVE_STATUSES:
        db.rollback()
        raise GenerationNotCancelableError
    was_running = generation.status == GENERATION_STATUS_RUNNING
    generation.status = GENERATION_STATUS_CANCELED
    generation.finished_at = now()
    prompt_id = generation.comfyui_prompt_id if was_running else None
    record_audit(
        db,
        actor,
        "image.generation.cancel",
        project_id=project_id,
        target_type="image_generation",
        target_id=generation.id,
    )
    db.commit()
    return CanceledGeneration(generation=generation, comfyui_prompt_id=prompt_id)


def delete_generation(db: Session, project_id: int, actor: Actor, generation_id: int) -> bool:
    """生成を削除する（削除した日時を入れるだけで、生成と画像のデータは残す）。

    生成がなければ False。queued・running なら GenerationNotDeletableError。
    作業者・取り消しと状態の確認がずれないよう、生成の行をロックしてから削除する。
    """
    generation = _lock_my_generation(db, project_id, actor_user_id(actor), generation_id)
    if generation is None:
        db.rollback()
        return False
    if generation.status in GENERATION_ACTIVE_STATUSES:
        db.rollback()
        raise GenerationNotDeletableError
    generation.deleted_at = now()
    record_audit(
        db,
        actor,
        "image.generation.delete",
        project_id=project_id,
        target_type="image_generation",
        target_id=generation.id,
    )
    db.commit()
    return True


def get_image_data(db: Session, project_id: int, user_id: int, image_id: int) -> bytes | None:
    """このプロジェクトの自分の削除していない生成の画像の PNG のバイト列。なければ None。"""
    image = db.scalars(
        select(GeneratedImage)
        .join(ImageGeneration, ImageGeneration.id == GeneratedImage.generation_id)
        .where(
            GeneratedImage.id == image_id,
            ImageGeneration.project_id == project_id,
            ImageGeneration.user_id == user_id,
            ImageGeneration.deleted_at.is_(None),
        )
        .options(undefer(GeneratedImage.data))
    ).one_or_none()
    return image.data if image is not None else None
