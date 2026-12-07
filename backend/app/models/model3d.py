"""3D モデルのテーブル（model3d_items。36_data_model3d.md）。"""

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Double,
    ForeignKey,
    Identity,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

# 名前・台本・Forma の版の最大の長さ（26_api_model3d.md の「4.」）
MODEL3D_TITLE_MAX_LENGTH = 100
MODEL3D_SCRIPT_MAX_LENGTH = 20_000
MODEL3D_FORMA_VERSION_MAX_LENGTH = 16


class Model3dItem(Base):
    """3D モデル。「プロジェクト × ユーザー」に保存し、本人だけが見られる。

    作るのに成功したものだけを保存する。削除しても行は残し、deleted_at に削除した日時を入れる。
    script・glb・preview_png は一覧では読まない（deferred。必要な API のときだけ読む）。
    """

    __tablename__ = "model3d_items"
    __table_args__ = (
        # 自分の 3D モデルの一覧を新しい順に取得するため
        Index("ix_model3d_items_project_id_user_id_id", "project_id", "user_id", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    project_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("projects.id"))
    # 作ったユーザー（本人だけが見られる）
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"))
    # 名前（0〜100 文字）
    title: Mapped[str] = mapped_column(
        String(MODEL3D_TITLE_MAX_LENGTH), server_default="", default=""
    )
    # 台本（Forma-Pipe）
    script: Mapped[str] = mapped_column(Text, deferred=True)
    # GLB のバイト列と大きさ（バイト）
    glb: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    glb_size: Mapped[int] = mapped_column(Integer)
    # プレビューの PNG（4 方向を 1 枚に並べたもの）
    preview_png: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    # 外形の寸法（メートル）
    size_x: Mapped[float] = mapped_column(Double)
    size_y: Mapped[float] = mapped_column(Double)
    size_z: Mapped[float] = mapped_column(Double)
    vertex_count: Mapped[int] = mapped_column(Integer)
    face_count: Mapped[int] = mapped_column(Integer)
    # つながっていない部品の数
    components: Mapped[int] = mapped_column(Integer)
    # すき間のない立体か
    watertight: Mapped[bool] = mapped_column(Boolean)
    # Forma の注意（文字列の配列。最大 10 件）
    warnings: Mapped[list[str]] = mapped_column(
        JSONB, server_default=text("'[]'::jsonb"), default=list
    )
    # Forma の計算の時間（ミリ秒）
    elapsed_ms: Mapped[int] = mapped_column(Integer)
    # 作ったときの Forma の版
    forma_version: Mapped[str] = mapped_column(String(MODEL3D_FORMA_VERSION_MAX_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # 削除した日時。空なら削除していない
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
