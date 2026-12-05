"""ボイスの生成の作成・一覧・取り消し・削除・音の取得。

28_api_voice.md の「5.」、38_data_voice.md。

生成は「プロジェクト × ユーザー」に保存し、本人だけが見られる（管理者も、ほかのユーザーの生成は
見られない）。決まりは効果音（app/services/sound_generations.py）と同じで、上限と例外は
画像生成・効果音と共通（app/services/generations.py）。voice には途中で止める API がないため、
取り消しでは状態を変えるだけにする。
"""

import bisect
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session, undefer

from app.models import User, VoiceGeneration
from app.models.generation import (
    GENERATION_ACTIVE_STATUSES,
    GENERATION_STATUS_CANCELED,
    GENERATION_STATUS_COMPLETED,
    GENERATION_STATUS_QUEUED,
)
from app.services.audit import Actor, actor_user_id, record_audit
from app.services.auth import now
from app.services.generations import (
    ACTIVE_GENERATIONS_MAX_COUNT,
    ActiveGenerationsLimitError,
    GenerationNotCancelableError,
    GenerationNotDeletableError,
)


@dataclass(frozen=True)
class VoiceGenerationParams:
    """ボイスの生成の設定（API の入力の確認と、声・スタイルの確認を通ったもの）。"""

    text: str
    voice: str
    style: str
    speed: float
    style_weight: float
    pitch: float


def _select_my_generation(
    project_id: int, user_id: int, generation_id: int
) -> Select[tuple[VoiceGeneration]]:
    """このプロジェクトの自分の生成で、削除していないものを選ぶ問い合わせ。"""
    return select(VoiceGeneration).where(
        VoiceGeneration.id == generation_id,
        VoiceGeneration.project_id == project_id,
        VoiceGeneration.user_id == user_id,
        VoiceGeneration.deleted_at.is_(None),
    )


def list_generations(db: Session, project_id: int, user_id: int) -> Sequence[VoiceGeneration]:
    """自分の生成（削除したものを除く）を、新しい順（id の大きい順）に返す。音は読まない。"""
    return db.scalars(
        select(VoiceGeneration)
        .where(
            VoiceGeneration.project_id == project_id,
            VoiceGeneration.user_id == user_id,
            VoiceGeneration.deleted_at.is_(None),
        )
        .order_by(VoiceGeneration.id.desc())
    ).all()


def get_generation(
    db: Session, project_id: int, user_id: int, generation_id: int
) -> VoiceGeneration | None:
    """このプロジェクトの自分の生成で、削除していないものを返す。なければ None。音は読まない。"""
    return db.scalars(_select_my_generation(project_id, user_id, generation_id)).one_or_none()


def active_generation_ids(db: Session) -> list[int]:
    """すべてのユーザーの queued・running のボイスの生成の ID を、小さい順に返す。

    待ちの順番の計算用。画像生成・効果音の待ちは数えない。
    """
    return list(
        db.scalars(
            select(VoiceGeneration.id)
            .where(VoiceGeneration.status.in_(GENERATION_ACTIVE_STATUSES))
            .order_by(VoiceGeneration.id)
        ).all()
    )


def queue_position(generation: VoiceGeneration, active_ids: Sequence[int]) -> int | None:
    """queued の生成の、自分より先にある queued・running の生成の数。ほかの状態では None。"""
    if generation.status != GENERATION_STATUS_QUEUED:
        return None
    return bisect.bisect_left(active_ids, generation.id)


def create_generation(
    db: Session, project_id: int, actor: Actor, params: VoiceGenerationParams
) -> VoiceGeneration:
    """生成を作る（queued にして待ちに入れる）。

    自分の queued・running のボイスの生成が、すべてのプロジェクトを通して上限（3 件）あるときは
    ActiveGenerationsLimitError（画像生成・効果音の待ちとは別に数える）。同じユーザーの同時の
    作成で上限を超えないよう、ユーザーの行をロックしてから数える。
    生成は actor のものになり、操作ログ（voice.generation.create。文章は入れず文字数だけ）を
    記録する。
    """
    user_id = actor_user_id(actor)
    # 外部キーの確認（生成の追加など）とはぶつからないよう、FOR NO KEY UPDATE にする
    db.execute(select(User.id).where(User.id == user_id).with_for_update(key_share=True))
    active_count = db.scalar(
        select(func.count())
        .select_from(VoiceGeneration)
        .where(
            VoiceGeneration.user_id == user_id,
            VoiceGeneration.status.in_(GENERATION_ACTIVE_STATUSES),
        )
    )
    if active_count is not None and active_count >= ACTIVE_GENERATIONS_MAX_COUNT:
        db.rollback()
        raise ActiveGenerationsLimitError
    generation = VoiceGeneration(
        project_id=project_id,
        user_id=user_id,
        status=GENERATION_STATUS_QUEUED,
        text=params.text,
        voice=params.voice,
        style=params.style,
        speed=params.speed,
        style_weight=params.style_weight,
        pitch=params.pitch,
        created_at=now(),
    )
    db.add(generation)
    # 操作ログに作った生成の ID を入れるため、先にフラッシュする
    db.flush()
    record_audit(
        db,
        actor,
        "voice.generation.create",
        project_id=project_id,
        target_type="voice_generation",
        target_id=generation.id,
        detail={"voice": params.voice, "style": params.style, "text_length": len(params.text)},
    )
    db.commit()
    return generation


def _lock_my_generation(
    db: Session, project_id: int, user_id: int, generation_id: int
) -> VoiceGeneration | None:
    """このプロジェクトの自分の削除していない生成の行を、ロックして返す。なければ None。"""
    return db.scalars(
        _select_my_generation(project_id, user_id, generation_id).with_for_update()
    ).one_or_none()


def cancel_generation(
    db: Session, project_id: int, actor: Actor, generation_id: int
) -> VoiceGeneration | None:
    """生成を取り消す（canceled にして finished_at を入れる）。生成がなければ None。

    作業者が完了を保存するのとぶつからないよう、生成の行をロックしてから状態を変える。
    queued・running でなければ GenerationNotCancelableError。running でも voice には何も送らない
    （voice の処理は最後まで続き、作業者が結果を捨てる。28_api_voice.md の「3.」）。
    """
    generation = _lock_my_generation(db, project_id, actor_user_id(actor), generation_id)
    if generation is None:
        db.rollback()
        return None
    if generation.status not in GENERATION_ACTIVE_STATUSES:
        db.rollback()
        raise GenerationNotCancelableError
    generation.status = GENERATION_STATUS_CANCELED
    generation.finished_at = now()
    record_audit(
        db,
        actor,
        "voice.generation.cancel",
        project_id=project_id,
        target_type="voice_generation",
        target_id=generation.id,
    )
    db.commit()
    return generation


def delete_generation(db: Session, project_id: int, actor: Actor, generation_id: int) -> bool:
    """生成を削除する（削除した日時を入れるだけで、行と音は残す）。

    生成がなければ False。queued・running なら GenerationNotDeletableError。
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
        "voice.generation.delete",
        project_id=project_id,
        target_type="voice_generation",
        target_id=generation.id,
    )
    db.commit()
    return True


def get_audio(db: Session, project_id: int, user_id: int, generation_id: int) -> bytes | None:
    """このプロジェクトの自分の削除していない、completed の生成の音（FLAC）。なければ None。"""
    generation = db.scalars(
        _select_my_generation(project_id, user_id, generation_id)
        .where(VoiceGeneration.status == GENERATION_STATUS_COMPLETED)
        .options(undefer(VoiceGeneration.audio))
    ).one_or_none()
    return generation.audio if generation is not None else None
