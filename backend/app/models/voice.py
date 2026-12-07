"""ボイスの生成のテーブル（38_data_voice.md）。

状態の値・error_message の長さは、画像生成・効果音と同じもの（app/models/generation.py）を使う。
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
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.generation import GENERATION_ERROR_MESSAGE_MAX_LENGTH

# 声の名前（voice のフォルダの名前）・スタイルの名前の最大の長さ（28_api_voice.md の「5.」）
VOICE_NAME_MAX_LENGTH = 100
VOICE_STYLE_MAX_LENGTH = 50

# audio_seconds（numeric(5,1)）に入る最大の秒数（08_backend_additions.md の「10.」）
VOICE_AUDIO_SECONDS_MAX = 9999.9


class VoiceGeneration(Base):
    """ボイスの生成（ジョブ）。「プロジェクト × ユーザー」に保存し、本人だけが見られる。

    ボイスの作業者（app/services/voice_worker.py）が queued のものを古い順に1件ずつ処理する。
    音（FLAC）は completed のときだけ audio に入る。削除しても行と音は残し、deleted_at に
    削除した日時を入れる。voice には途中で止める API がないため、comfyui_prompt_id に
    当たる列はない。
    """

    __tablename__ = "voice_generations"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'running', 'completed', 'error', 'canceled')", name="status"
        ),
        # 自分の生成の一覧を新しい順に取得するため
        Index("ix_voice_generations_project_id_user_id_id", "project_id", "user_id", "id"),
        # 待っている生成を古い順に探す・待ちの順番を数えるため
        Index("ix_voice_generations_status_id", "status", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    project_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("projects.id"))
    # 生成を作ったユーザー（本人だけが見られる）
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(String(16))
    # 文章（1〜300 文字）
    text: Mapped[str] = mapped_column(Text)
    # 声の名前。声のフォルダを消したあとも残す（一覧で何の声で作ったかを出すため）
    voice: Mapped[str] = mapped_column(String(VOICE_NAME_MAX_LENGTH))
    style: Mapped[str] = mapped_column(String(VOICE_STYLE_MAX_LENGTH))
    # 速さ（0.5〜2.0）・スタイルの強さ（0.0〜10.0）・声の高さ（0.7〜1.3）。小数第 1 位まで。
    # Python では float で扱う
    speed: Mapped[float] = mapped_column(Numeric(2, 1, asdecimal=False))
    style_weight: Mapped[float] = mapped_column(Numeric(3, 1, asdecimal=False))
    pitch: Mapped[float] = mapped_column(Numeric(2, 1, asdecimal=False))
    # 音（FLAC のバイト列）。一覧では読まない（deferred。音の取得の API のときだけ読む）
    audio: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    # audio の大きさ（バイト）と長さ（秒。小数第 1 位まで）
    audio_size: Mapped[int | None] = mapped_column(Integer)
    audio_seconds: Mapped[float | None] = mapped_column(Numeric(5, 1, asdecimal=False))
    # error のときの理由
    error_message: Mapped[str | None] = mapped_column(String(GENERATION_ERROR_MESSAGE_MAX_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # 生成を始めた日時
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # 完了・失敗・取り消しの日時
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # 削除した日時。空なら削除していない
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
