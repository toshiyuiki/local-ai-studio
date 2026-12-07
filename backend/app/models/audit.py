"""操作ログのテーブル（audit_logs。34_data_usage_audit.md の「1.」）。"""

from datetime import datetime
from typing import Any, Literal

from sqlalchemy import BigInteger, DateTime, ForeignKey, Identity, Index, String, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

# 列の最大の長さ
AUDIT_LOGIN_ID_MAX_LENGTH = 32
AUDIT_ACTION_MAX_LENGTH = 64
AUDIT_TARGET_TYPE_MAX_LENGTH = 32


class AuditLog(Base):
    """操作ログ。誰がいつ何をしたかを、操作と同じトランザクションで1行ずつ足す。

    行は変更・削除しない。detail にはパスワード・本文・プロンプトなどを入れない
    （34_data_usage_audit.md の「2.」）。
    """

    __tablename__ = "audit_logs"
    __table_args__ = (
        # ユーザーで絞り込み、新しい順に並べるため
        Index("ix_audit_logs_user_id_id", "user_id", "id"),
        # 操作の種類（前方一致）で絞り込み、新しい順に並べるため
        Index("ix_audit_logs_action_id", "action", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # 操作したユーザー。ログインの失敗で、ログイン ID に当たるユーザーがいないときは空
    user_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("users.id"))
    # 操作したユーザーのログイン ID（その時の値を写す）。ログインの失敗では入力された値
    login_id: Mapped[str] = mapped_column(String(AUDIT_LOGIN_ID_MAX_LENGTH))
    # 操作の種類（24_api_usage_audit.md の「4.」の表）
    action: Mapped[str] = mapped_column(String(AUDIT_ACTION_MAX_LENGTH))
    # 操作したプロジェクト（プロジェクトに関わる操作のとき）
    project_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("projects.id"))
    # 操作の対象の種類と ID
    target_type: Mapped[str | None] = mapped_column(String(AUDIT_TARGET_TYPE_MAX_LENGTH))
    target_id: Mapped[int | None] = mapped_column(BigInteger)
    # 操作の内容（変えた項目と値など）
    detail: Mapped[dict[str, Any]] = mapped_column(
        JSONB, server_default=text("'{}'::jsonb"), default=dict
    )


# 操作の種類（24_api_usage_audit.md の「4.」の表と、25_api_image_search.md の「7.」）。
# API の AuditLog の action の選択肢にもなる
AuditAction = Literal[
    "auth.login",
    "auth.login_failed",
    "auth.logout",
    "auth.password_change",
    "admin.user.create",
    "admin.user.update",
    "admin.project.create",
    "admin.project.update",
    "admin.member.add",
    "admin.member.remove",
    "admin.project_llm_models.update",
    # LLM のファイルからの取り込みと削除（21_api_llm_chat.md の「9.」）
    "admin.llm_model.import",
    "admin.llm_model.delete",
    "admin.project_image_models.update",
    "admin.project_loras.update",
    "admin.project_knowledge_bases.update",
    "admin.knowledge_base.create",
    "admin.knowledge_base.update",
    "admin.document.create",
    "admin.document.delete",
    "admin.document.retry",
    "admin.project_image_libraries.update",
    "admin.image_library.create",
    "admin.image_library.update",
    "admin.library_image.create",
    "admin.library_image.delete",
    "admin.library_image.retry",
    "chat.conversation.create",
    "chat.conversation.update",
    "chat.conversation.delete",
    "chat.message.send",
    "rag.conversation.create",
    "rag.conversation.update",
    "rag.conversation.delete",
    "rag.message.send",
    "image.generation.create",
    "image.generation.cancel",
    "image.generation.delete",
    # 記録するのは feature/7-image-search の検索の API（25_api_image_search.md の「7.」）
    "image_search.search",
    # 3D モデル（26_api_model3d.md の「6.」）
    "model3d.item.create",
    "model3d.item.update",
    "model3d.item.delete",
    # 効果音（27_api_sound.md の「7.」）
    "sound.generation.create",
    "sound.generation.cancel",
    "sound.generation.delete",
    # ボイス（28_api_voice.md の「7.」）
    "voice.generation.create",
    "voice.generation.cancel",
    "voice.generation.delete",
]

# 操作の対象の種類（34_data_usage_audit.md の audit_logs の target_type と、
# 25_api_image_search.md の「7.」、26_api_model3d.md の「6.」、27_api_sound.md の「7.」、
# 28_api_voice.md の「7.」）
AuditTargetType = Literal[
    "user",
    "project",
    "knowledge_base",
    "document",
    "conversation",
    "image_generation",
    "image_library",
    "library_image",
    "model3d_item",
    "sound_generation",
    "voice_generation",
]
