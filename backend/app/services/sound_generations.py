"""効果音の生成の作成・一覧・取り消し・削除・音の取得
（27_api_sound.md の「5.」、37_data_sound.md）。

生成は「プロジェクト × ユーザー」に保存し、本人だけが見られる（管理者も、ほかのユーザーの生成は
見られない）。決まりは画像生成（app/services/image_generations.py）と同じ。
"""

import bisect
import secrets
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session, undefer

from app.models import SoundGeneration, User
from app.models.image import (
    GENERATION_ACTIVE_STATUSES,
    GENERATION_STATUS_CANCELED,
    GENERATION_STATUS_COMPLETED,
    GENERATION_STATUS_QUEUED,
    GENERATION_STATUS_RUNNING,
)
from app.services.audit import Actor, actor_user_id, record_audit
from app.services.auth import now
from app.services.image_generations import (
    ACTIVE_GENERATIONS_MAX_COUNT,
    SEED_MAX,
    ActiveGenerationsLimitError,
    GenerationNotCancelableError,
    GenerationNotDeletableError,
)

__all__ = [
    "ActiveGenerationsLimitError",
    "GenerationNotCancelableError",
    "GenerationNotDeletableError",
]


@dataclass(frozen=True)
class SoundGenerationParams:
    """効果音の生成の設定（API の入力の確認を通ったもの）。"""

    prompt: str
    negative_prompt: str
    # 長さ（秒。小数第 1 位まで）
    seconds: float
    steps: int
    seed: int | None


def _select_my_generation(
    project_id: int, user_id: int, generation_id: int
) -> Select[tuple[SoundGeneration]]:
    """このプロジェクトの自分の生成で、削除していないものを選ぶ問い合わせ。"""
    return select(SoundGeneration).where(
        SoundGeneration.id == generation_id,
        SoundGeneration.project_id == project_id,
        SoundGeneration.user_id == user_id,
        SoundGeneration.deleted_at.is_(None),
    )


def list_generations(db: Session, project_id: int, user_id: int) -> Sequence[SoundGeneration]:
    """自分の生成（削除したものを除く）を、新しい順（id の大きい順）に返す。音は読まない。"""
    return db.scalars(
        select(SoundGeneration)
        .where(
            SoundGeneration.project_id == project_id,
            SoundGeneration.user_id == user_id,
            SoundGeneration.deleted_at.is_(None),
        )
        .order_by(SoundGeneration.id.desc())
    ).all()


def get_generation(
    db: Session, project_id: int, user_id: int, generation_id: int
) -> SoundGeneration | None:
    """このプロジェクトの自分の生成で、削除していないものを返す。なければ None。音は読まない。"""
    return db.scalars(_select_my_generation(project_id, user_id, generation_id)).one_or_none()


def active_generation_ids(db: Session) -> list[int]:
    """すべてのユーザーの queued・running の効果音の生成の ID を、小さい順に返す。

    待ちの順番の計算用。画像生成の待ちは数えない。
    """
    return list(
        db.scalars(
            select(SoundGeneration.id)
            .where(SoundGeneration.status.in_(GENERATION_ACTIVE_STATUSES))
            .order_by(SoundGeneration.id)
        ).all()
    )


def queue_position(generation: SoundGeneration, active_ids: Sequence[int]) -> int | None:
    """queued の生成の、自分より先にある queued・running の生成の数。ほかの状態では None。

    active_ids は active_generation_ids で取得した、小さい順の ID。
    """
    if generation.status != GENERATION_STATUS_QUEUED:
        return None
    return bisect.bisect_left(active_ids, generation.id)


def create_generation(
    db: Session, project_id: int, actor: Actor, params: SoundGenerationParams
) -> SoundGeneration:
    """生成を作る（queued にして待ちに入れる）。

    自分の queued・running の効果音の生成が、すべてのプロジェクトを通して上限（3 件）あるときは
    ActiveGenerationsLimitError（画像生成の待ちとは別に数える）。同じユーザーの同時の作成で
    上限を超えないよう、ユーザーの行をロックしてから数える。
    シードを省略したら、0〜4294967295 から乱数で決める。
    生成は actor のものになり、操作ログ（sound.generation.create。説明は入れない）を記録する。
    """
    user_id = actor_user_id(actor)
    # 外部キーの確認（生成の追加など）とはぶつからないよう、FOR NO KEY UPDATE にする
    db.execute(select(User.id).where(User.id == user_id).with_for_update(key_share=True))
    active_count = db.scalar(
        select(func.count())
        .select_from(SoundGeneration)
        .where(
            SoundGeneration.user_id == user_id,
            SoundGeneration.status.in_(GENERATION_ACTIVE_STATUSES),
        )
    )
    if active_count is not None and active_count >= ACTIVE_GENERATIONS_MAX_COUNT:
        db.rollback()
        raise ActiveGenerationsLimitError
    seed = params.seed if params.seed is not None else secrets.randbelow(SEED_MAX + 1)
    generation = SoundGeneration(
        project_id=project_id,
        user_id=user_id,
        status=GENERATION_STATUS_QUEUED,
        prompt=params.prompt,
        negative_prompt=params.negative_prompt,
        seconds=params.seconds,
        steps=params.steps,
        seed=seed,
        created_at=now(),
    )
    db.add(generation)
    # 操作ログに作った生成の ID を入れるため、先にフラッシュする
    db.flush()
    record_audit(
        db,
        actor,
        "sound.generation.create",
        project_id=project_id,
        target_type="sound_generation",
        target_id=generation.id,
        detail={"seconds": params.seconds, "steps": params.steps},
    )
    db.commit()
    return generation


def _lock_my_generation(
    db: Session, project_id: int, user_id: int, generation_id: int
) -> SoundGeneration | None:
    """このプロジェクトの自分の削除していない生成の行を、ロックして返す。なければ None。"""
    return db.scalars(
        _select_my_generation(project_id, user_id, generation_id).with_for_update()
    ).one_or_none()


@dataclass(frozen=True)
class CanceledSoundGeneration:
    """生成を取り消した結果。"""

    generation: SoundGeneration
    # ComfyUI に取り消しを送る prompt_id（running で、ComfyUI に送ったあとのときだけ）
    comfyui_prompt_id: str | None


def cancel_generation(
    db: Session, project_id: int, actor: Actor, generation_id: int
) -> CanceledSoundGeneration | None:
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
        "sound.generation.cancel",
        project_id=project_id,
        target_type="sound_generation",
        target_id=generation.id,
    )
    db.commit()
    return CanceledSoundGeneration(generation=generation, comfyui_prompt_id=prompt_id)


def delete_generation(db: Session, project_id: int, actor: Actor, generation_id: int) -> bool:
    """生成を削除する（削除した日時を入れるだけで、行と音は残す）。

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
        "sound.generation.delete",
        project_id=project_id,
        target_type="sound_generation",
        target_id=generation.id,
    )
    db.commit()
    return True


def get_audio(db: Session, project_id: int, user_id: int, generation_id: int) -> bytes | None:
    """このプロジェクトの自分の削除していない、completed の生成の音（FLAC）。なければ None。"""
    generation = db.scalars(
        _select_my_generation(project_id, user_id, generation_id)
        .where(SoundGeneration.status == GENERATION_STATUS_COMPLETED)
        .options(undefer(SoundGeneration.audio))
    ).one_or_none()
    return generation.audio if generation is not None else None
