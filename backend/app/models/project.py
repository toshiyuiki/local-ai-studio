"""プロジェクトのテーブル（projects）と、メンバーのテーブル（project_members）。"""

from datetime import datetime
from typing import Literal, get_args

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Identity, String, Text, false
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

# プロジェクトで有効にできる AI 機能の名前（API の features の項目名）。
# 機能を足すときは、ここと、Project の {機能}_enabled の列と、schemas の features の型
# （ProjectFeatures・ProjectFeaturesCreate・ProjectFeaturesUpdate）に足す
Feature = Literal["chat", "image", "rag", "image_search", "model3d", "sound", "voice"]
FEATURES: tuple[Feature, ...] = get_args(Feature)


def feature_column(feature: Feature) -> str:
    """機能の名前から、Project の列の名前（{機能}_enabled）を作る。"""
    return f"{feature}_enabled"


class Project(Base):
    """プロジェクト。削除せず、アーカイブ（is_archived=True）で扱う。"""

    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    description: Mapped[str] = mapped_column(Text, server_default="", default="")
    # 有効な AI 機能。API では features（FEATURES の名前）にまとめて返す
    chat_enabled: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    image_enabled: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    rag_enabled: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    image_search_enabled: Mapped[bool] = mapped_column(
        Boolean, server_default=false(), default=False
    )
    model3d_enabled: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    # 効果音（37_data_sound.md）
    sound_enabled: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    # ボイス（38_data_voice.md）
    voice_enabled: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    is_archived: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ProjectMember(Base):
    """プロジェクトのメンバー。外すときは行を削除する（チャット履歴などのデータは残る）。"""

    __tablename__ = "project_members"

    project_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("projects.id"), primary_key=True)
    # ユーザーから参加しているプロジェクトを引くため、user_id にもインデックスを付ける
    # （主キーは project_id が先のため、user_id だけの検索には使えない）
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id"), primary_key=True, index=True
    )
    # メンバーに追加した日時
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
