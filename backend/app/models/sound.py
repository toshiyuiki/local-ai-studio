"""効果音の生成のテーブル（37_data_sound.md）。

状態の値・prompt_id・error_message の長さは、画像生成（app/models/image.py）と同じものを使う。
"""

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    LargeBinary,
    Numeric,
    SmallInteger,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.generation import COMFYUI_PROMPT_ID_MAX_LENGTH, GENERATION_ERROR_MESSAGE_MAX_LENGTH


class SoundGeneration(Base):
    """効果音の生成（ジョブ）。「プロジェクト × ユーザー」に保存し、本人だけが見られる。

    効果音の作業者（app/services/sound_worker.py）が queued のものを古い順に1件ずつ処理する。
    音（FLAC）は completed のときだけ audio に入る。1 回の生成で音は 1 つのため、別のテーブルに
    しない。削除しても行と音は残し、deleted_at に削除した日時を入れる。
    """

    __tablename__ = "sound_generations"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'running', 'completed', 'error', 'canceled')", name="status"
        ),
        # 自分の生成の一覧を新しい順に取得するため
        Index("ix_sound_generations_project_id_user_id_id", "project_id", "user_id", "id"),
        # 待っている生成を古い順に探す・待ちの順番を数えるため
        Index("ix_sound_generations_status_id", "status", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    project_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("projects.id"))
    # 生成を作ったユーザー（本人だけが見られる）
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(String(16))
    # 説明（英語で入力する）
    prompt: Mapped[str] = mapped_column(Text)
    # 除きたい音
    negative_prompt: Mapped[str] = mapped_column(Text, server_default="", default="")
    # 長さ（秒。0.1〜10.0、小数第 1 位まで）。Python では float で扱う
    seconds: Mapped[float] = mapped_column(Numeric(3, 1, asdecimal=False))
    steps: Mapped[int] = mapped_column(SmallInteger)
    # 作るときに省略したら、backend が決めた値を入れる
    seed: Mapped[int] = mapped_column(BigInteger)
    # ComfyUI の prompt_id（POST /prompt に送ったあとに入れる。取り消しに使う）
    comfyui_prompt_id: Mapped[str | None] = mapped_column(String(COMFYUI_PROMPT_ID_MAX_LENGTH))
    # 音（FLAC のバイト列）。一覧では読まない（deferred。音の取得の API のときだけ読む）
    audio: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    # audio の大きさ（バイト）
    audio_size: Mapped[int | None] = mapped_column(Integer)
    # error のときの理由
    error_message: Mapped[str | None] = mapped_column(String(GENERATION_ERROR_MESSAGE_MAX_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # 生成を始めた日時
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # 完了・失敗・取り消しの日時
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # 削除した日時。空なら削除していない
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
