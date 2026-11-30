"""画像ライブラリ・ライブラリの画像・プロジェクトへの割り当てのテーブル（35_data_image_search.md）。"""

from datetime import datetime
from typing import Literal

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

# ライブラリの名称・画像の名前の最大の長さ
IMAGE_LIBRARY_NAME_MAX_LENGTH = 100
LIBRARY_IMAGE_NAME_MAX_LENGTH = 200
# 画像の content_type・error_message・モデル名の最大の長さ
LIBRARY_IMAGE_CONTENT_TYPE_MAX_LENGTH = 32
LIBRARY_IMAGE_ERROR_MESSAGE_MAX_LENGTH = 200
LIBRARY_IMAGE_MODEL_MAX_LENGTH = 200

# 特徴の次元（CLIP ViT-B/32 は 512、DINOv2-base は 768）
CHARACTER_EMBEDDING_DIMENSIONS = 512
SIMILAR_EMBEDDING_DIMENSIONS = 768

# 画像の特徴の状態（文書と同じ）
LIBRARY_IMAGE_STATUS_PENDING = "pending"
LIBRARY_IMAGE_STATUS_PROCESSING = "processing"
LIBRARY_IMAGE_STATUS_READY = "ready"
LIBRARY_IMAGE_STATUS_ERROR = "error"

# 画像検索の種類（character：同じキャラ（CLIP の特徴）、similar：類似画像（DINOv2 の特徴））。
# API の mode の選択肢にもなる（25_api_image_search.md の「6.」）
SearchMode = Literal["character", "similar"]
SEARCH_MODE_CHARACTER: SearchMode = "character"
SEARCH_MODE_SIMILAR: SearchMode = "similar"


class ImageLibrary(Base):
    """画像ライブラリ。削除せず、アーカイブ（is_archived=True）で扱う。"""

    __tablename__ = "image_libraries"

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    name: Mapped[str] = mapped_column(String(IMAGE_LIBRARY_NAME_MAX_LENGTH), unique=True)
    description: Mapped[str] = mapped_column(Text, server_default="", default="")
    is_archived: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class LibraryImage(Base):
    """ライブラリの画像。削除するときは行を削除する（検索の対象から確実に外すため）。

    元の画像・サムネイル・特徴の列は大きいため、deferred にして一覧では読まない
    （35_data_image_search.md）。使うときは undefer するか、属性を読んで取り出す。
    """

    __tablename__ = "library_images"
    __table_args__ = (
        # 同じライブラリに同じ名前の画像を2つ置かない
        UniqueConstraint("library_id", "name"),
        CheckConstraint(
            "content_type IN ('image/jpeg', 'image/png', 'image/webp')", name="content_type"
        ),
        CheckConstraint("status IN ('pending', 'processing', 'ready', 'error')", name="status"),
        # ready なら、大きさ・サムネイル・2つの特徴とモデル名が入っている
        CheckConstraint(
            "status <> 'ready' OR (width IS NOT NULL AND height IS NOT NULL"
            " AND thumbnail IS NOT NULL AND character_embedding IS NOT NULL"
            " AND similar_embedding IS NOT NULL AND character_model IS NOT NULL"
            " AND similar_model IS NOT NULL)",
            name="ready_columns",
        ),
        # 特徴を待っている画像を古い順に探すため
        Index("ix_library_images_status_id", "status", "id"),
        # ライブラリの画像の一覧のため
        Index("ix_library_images_library_id_id", "library_id", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    library_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("image_libraries.id"))
    # ファイル名（例：chara_01.png）
    name: Mapped[str] = mapped_column(String(LIBRARY_IMAGE_NAME_MAX_LENGTH))
    # 元の画像の形式（image/jpeg・image/png・image/webp）
    content_type: Mapped[str] = mapped_column(String(LIBRARY_IMAGE_CONTENT_TYPE_MAX_LENGTH))
    # 元の画像（アップロードされたバイト列をそのまま）
    data: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    byte_size: Mapped[int] = mapped_column(Integer)
    # 幅・高さ（ready になったときに入れる）
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    # サムネイル（長い辺 256px の WebP。ready になったときに入れる）
    thumbnail: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    # 同じキャラの検索の特徴（CLIP）と、類似画像の検索の特徴（DINOv2）
    character_embedding: Mapped[list[float] | None] = mapped_column(
        Vector(CHARACTER_EMBEDDING_DIMENSIONS), deferred=True
    )
    similar_embedding: Mapped[list[float] | None] = mapped_column(
        Vector(SIMILAR_EMBEDDING_DIMENSIONS), deferred=True
    )
    # 特徴を作ったモデル名
    character_model: Mapped[str | None] = mapped_column(String(LIBRARY_IMAGE_MODEL_MAX_LENGTH))
    similar_model: Mapped[str | None] = mapped_column(String(LIBRARY_IMAGE_MODEL_MAX_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    # error のときの理由
    error_message: Mapped[str | None] = mapped_column(
        String(LIBRARY_IMAGE_ERROR_MESSAGE_MAX_LENGTH)
    )
    # 登録した管理者
    created_by: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"))
    # 登録した日時
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # 状態が変わった日時
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ProjectImageLibrary(Base):
    """プロジェクトで使える画像ライブラリ。外すときは行を削除する。"""

    __tablename__ = "project_image_libraries"

    project_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("projects.id"), primary_key=True)
    library_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("image_libraries.id"), primary_key=True
    )
    # 割り当てた日時
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
