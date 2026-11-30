"""画像生成モデル・LoRA の許可、画像の生成、生成した画像のテーブル（33_data_image.md）。"""

from datetime import datetime
from decimal import Decimal
from typing import Any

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
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

# 画像生成モデル・LoRA の名前（ComfyUI のファイル名）の最大の長さ
IMAGE_MODEL_NAME_MAX_LENGTH = 200
LORA_NAME_MAX_LENGTH = 200

# 生成の状態（33_data_image.md の image_generations の status）
GENERATION_STATUS_QUEUED = "queued"
GENERATION_STATUS_RUNNING = "running"
GENERATION_STATUS_COMPLETED = "completed"
GENERATION_STATUS_ERROR = "error"
GENERATION_STATUS_CANCELED = "canceled"
# 待ち・生成中（取り消せる・削除できない・1人 3 件までと数える状態）
GENERATION_ACTIVE_STATUSES = (GENERATION_STATUS_QUEUED, GENERATION_STATUS_RUNNING)

# サンプラー
SAMPLER_LCM = "lcm"
SAMPLER_EULER = "euler"

# ComfyUI の prompt_id・error_message の最大の長さ
COMFYUI_PROMPT_ID_MAX_LENGTH = 64
GENERATION_ERROR_MESSAGE_MAX_LENGTH = 200


class ProjectImageModel(Base):
    """プロジェクトで許可する画像生成モデル。ComfyUI のチェックポイントのファイル名で許可する。

    許可を外すときは行を削除する（そのモデルで作った生成と画像は残る）。
    LoRA の許可（ProjectLora）と同じ処理で扱えるよう、名前の列は Python では name で読む。
    """

    __tablename__ = "project_image_models"

    project_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("projects.id"), primary_key=True)
    name: Mapped[str] = mapped_column(
        "model_name", String(IMAGE_MODEL_NAME_MAX_LENGTH), primary_key=True
    )
    # 許可した日時
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ProjectLora(Base):
    """プロジェクトで許可する LoRA。ComfyUI の LoRA のファイル名で許可する。

    許可を外すときは行を削除する（その LoRA で作った生成と画像は残る）。
    名前の列は Python では name で読む（ProjectImageModel と同じ）。
    """

    __tablename__ = "project_loras"

    project_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("projects.id"), primary_key=True)
    name: Mapped[str] = mapped_column("lora_name", String(LORA_NAME_MAX_LENGTH), primary_key=True)
    # 許可した日時
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ImageGeneration(Base):
    """画像の生成（ジョブ）。「プロジェクト × ユーザー」に保存し、本人だけが見られる。

    生成の作業者（app/services/image_worker.py）が queued のものを古い順に1件ずつ処理する。
    削除しても行は残し、deleted_at に削除した日時を入れる。
    """

    __tablename__ = "image_generations"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'running', 'completed', 'error', 'canceled')", name="status"
        ),
        CheckConstraint("sampler IN ('lcm', 'euler')", name="sampler"),
        # 自分の生成の一覧を新しい順に取得するため
        Index("ix_image_generations_project_id_user_id_id", "project_id", "user_id", "id"),
        # 待っている生成を古い順に探す・待ちの順番を数えるため
        Index("ix_image_generations_status_id", "status", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    project_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("projects.id"))
    # 生成を作ったユーザー（本人だけが見られる）
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(String(16))
    prompt: Mapped[str] = mapped_column(Text)
    negative_prompt: Mapped[str] = mapped_column(Text, server_default="", default="")
    # 画像生成モデルのファイル名
    model_name: Mapped[str] = mapped_column(String(IMAGE_MODEL_NAME_MAX_LENGTH))
    # 使う LoRA と強さ（[{"name": "...", "strength": 1.0}]、選んだ順。強さは小数第2位で丸める）
    loras: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, server_default=text("'[]'::jsonb"), default=list
    )
    width: Mapped[int] = mapped_column(SmallInteger)
    height: Mapped[int] = mapped_column(SmallInteger)
    sampler: Mapped[str] = mapped_column(String(16))
    steps: Mapped[int] = mapped_column(SmallInteger)
    cfg: Mapped[Decimal] = mapped_column(Numeric(3, 1))
    # 作るときに省略したら、backend が決めた値を入れる
    seed: Mapped[int] = mapped_column(BigInteger)
    # 枚数
    batch_size: Mapped[int] = mapped_column(SmallInteger)
    # ComfyUI の prompt_id（POST /prompt に送ったあとに入れる。取り消しに使う）
    comfyui_prompt_id: Mapped[str | None] = mapped_column(String(COMFYUI_PROMPT_ID_MAX_LENGTH))
    # error のときの理由
    error_message: Mapped[str | None] = mapped_column(String(GENERATION_ERROR_MESSAGE_MAX_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # 生成を始めた日時
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # 完了・失敗・取り消しの日時
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # 削除した日時。空なら削除していない
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class GeneratedImage(Base):
    """生成した画像（PNG のバイト列を DB に保存する）。

    生成が completed になるときに、まとめて保存する。削除の日時は持たず、
    生成（image_generations）の deleted_at で見えなくする。
    data は一覧では読まない（deferred。画像の取得の API のときだけ読む）。
    """

    __tablename__ = "generated_images"
    __table_args__ = (UniqueConstraint("generation_id", "image_index"),)

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    generation_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("image_generations.id"))
    # 生成の中の順番（0 から）
    image_index: Mapped[int] = mapped_column(SmallInteger)
    # PNG のバイト列
    data: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    # data の大きさ（バイト）
    byte_size: Mapped[int] = mapped_column(Integer)
    # 保存した日時
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
