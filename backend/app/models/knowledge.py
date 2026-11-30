"""ナレッジ・文書・チャンク・プロジェクトへの割り当てのテーブル（32_data_rag.md）。"""

from datetime import datetime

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
    String,
    Text,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.llm import LLM_MODEL_NAME_MAX_LENGTH

# ナレッジの名称・文書の名前の最大の長さ
KNOWLEDGE_BASE_NAME_MAX_LENGTH = 100
DOCUMENT_NAME_MAX_LENGTH = 200
# 文書の error_message の最大の長さ
DOCUMENT_ERROR_MESSAGE_MAX_LENGTH = 200

# 埋め込みの次元（granite-embedding:278m は 768 次元）
EMBEDDING_DIMENSIONS = 768

# 文書の埋め込みの状態
DOCUMENT_STATUS_PENDING = "pending"
DOCUMENT_STATUS_PROCESSING = "processing"
DOCUMENT_STATUS_READY = "ready"
DOCUMENT_STATUS_ERROR = "error"


class KnowledgeBase(Base):
    """ナレッジ。削除せず、アーカイブ（is_archived=True）で扱う。"""

    __tablename__ = "knowledge_bases"

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    name: Mapped[str] = mapped_column(String(KNOWLEDGE_BASE_NAME_MAX_LENGTH), unique=True)
    description: Mapped[str] = mapped_column(Text, server_default="", default="")
    is_archived: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Document(Base):
    """ナレッジの文書。本文（テキスト）だけを保存し、元のファイルは保存しない。

    削除するときは行を削除する（チャンクも一緒に消える）。
    """

    __tablename__ = "documents"
    __table_args__ = (
        # 同じナレッジに同じ名前の文書を2つ置かない
        UniqueConstraint("knowledge_base_id", "name"),
        CheckConstraint("status IN ('pending', 'processing', 'ready', 'error')", name="status"),
        # 埋め込みを待っている文書を古い順に探すため
        Index("ix_documents_status_id", "status", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    knowledge_base_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("knowledge_bases.id"))
    # ファイル名（例：就業規則.md）
    name: Mapped[str] = mapped_column(String(DOCUMENT_NAME_MAX_LENGTH))
    # 本文（改行は LF にそろえる）
    content: Mapped[str] = mapped_column(Text)
    # 本文の文字数（Python の len()）
    char_count: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16))
    # error のときの理由
    error_message: Mapped[str | None] = mapped_column(String(DOCUMENT_ERROR_MESSAGE_MAX_LENGTH))
    # 作ったチャンクの数（ready になったときに入れる）
    chunk_count: Mapped[int] = mapped_column(Integer, server_default="0", default=0)
    # 埋め込みに使ったモデル名（ready になったときに入れる）
    embedding_model: Mapped[str | None] = mapped_column(String(LLM_MODEL_NAME_MAX_LENGTH))
    # 登録した管理者
    created_by: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # 状態が変わった日時
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class DocumentChunk(Base):
    """文書のチャンクと、その埋め込み。ベクトルの索引は作らない（32_data_rag.md）。"""

    __tablename__ = "document_chunks"
    __table_args__ = (UniqueConstraint("document_id", "chunk_index"),)

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    # 文書を削除すると、チャンクも一緒に削除する
    document_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("documents.id", ondelete="CASCADE")
    )
    # 文書の中の順番（0 から）
    chunk_index: Mapped[int] = mapped_column(Integer)
    content: Mapped[str] = mapped_column(Text)
    embedding: Mapped[list[float]] = mapped_column(Vector(EMBEDDING_DIMENSIONS))


class ProjectKnowledgeBase(Base):
    """プロジェクトで使えるナレッジ。外すときは行を削除する（会話・メッセージは残る）。"""

    __tablename__ = "project_knowledge_bases"

    project_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("projects.id"), primary_key=True)
    knowledge_base_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("knowledge_bases.id"), primary_key=True
    )
    # 割り当てた日時
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
