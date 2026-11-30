"""会話のテーブル（conversations）、メッセージのテーブル（messages）、応答の根拠のテーブル
（message_sources）。31_data_llm_chat.md、32_data_rag.md。"""

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.knowledge import DOCUMENT_NAME_MAX_LENGTH
from app.models.llm import LLM_MODEL_NAME_MAX_LENGTH

# 会話のタイトルの最大の長さ
CONVERSATION_TITLE_MAX_LENGTH = 100

# 会話の種類（チャットか RAG か。32_data_rag.md）
KIND_CHAT = "chat"
KIND_RAG = "rag"

# メッセージの役割
ROLE_USER = "user"
ROLE_ASSISTANT = "assistant"

# メッセージの状態（ユーザーのメッセージは常に completed）
STATUS_COMPLETED = "completed"
STATUS_INTERRUPTED = "interrupted"
STATUS_ERROR = "error"


class Conversation(Base):
    """会話。「プロジェクト × ユーザー」に保存し、本人だけが見られる。

    削除しても行は残し、deleted_at に削除した日時を入れる。
    """

    __tablename__ = "conversations"
    __table_args__ = (
        # kind が rag のときだけ knowledge_base_id が入る（chat なら空、rag なら必須）
        CheckConstraint(
            "(kind = 'chat' AND knowledge_base_id IS NULL)"
            " OR (kind = 'rag' AND knowledge_base_id IS NOT NULL)",
            name="kind",
        ),
        # 一覧の取得のため（自分の会話を種類ごとに updated_at の順に取る）
        Index(
            "ix_conversations_project_id_user_id_kind_updated_at",
            "project_id",
            "user_id",
            "kind",
            "updated_at",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    project_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("projects.id"))
    # 会話を作ったユーザー
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"))
    # 会話の種類（chat か rag）
    kind: Mapped[str] = mapped_column(String(16), server_default=KIND_CHAT, default=KIND_CHAT)
    # RAG の会話で使うナレッジ（作るときに決め、変えない。チャットの会話は空）
    knowledge_base_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("knowledge_bases.id")
    )
    # 最初のメッセージを送るまでは空
    title: Mapped[str | None] = mapped_column(String(CONVERSATION_TITLE_MAX_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # 作成・タイトルの変更・最後のメッセージの保存の日時
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # 削除した日時。空なら削除していない
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Message(Base):
    """会話のメッセージ。並び順は id の順。

    応答（assistant）は、作り終わったとき（完了・停止・エラー）に1回だけ保存する。
    """

    __tablename__ = "messages"
    __table_args__ = (
        CheckConstraint("role IN ('user', 'assistant')", name="role"),
        CheckConstraint("status IN ('completed', 'interrupted', 'error')", name="status"),
        # 会話の中のメッセージを順に取得するため
        Index("ix_messages_conversation_id_id", "conversation_id", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    conversation_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("conversations.id"))
    role: Mapped[str] = mapped_column(String(16))
    # 応答が途中で終わったときは、それまでの文字列（空もある）
    content: Mapped[str] = mapped_column(Text)
    # 送信のときに選んだモデル名（ユーザーのメッセージにも同じ値を入れる）
    model: Mapped[str] = mapped_column(String(LLM_MODEL_NAME_MAX_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    # ユーザーのメッセージは送信の日時、応答は保存の日時
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # 応答を作るときに Ollama が読んだトークン数（最後の行の prompt_eval_count。
    # 34_data_usage_audit.md）。完了した応答で、Ollama が数を返したときだけ入れる
    prompt_tokens: Mapped[int | None] = mapped_column(Integer)
    # 応答のトークン数（最後の行の eval_count）。入れる条件は prompt_tokens と同じ
    completion_tokens: Mapped[int | None] = mapped_column(Integer)


class MessageSource(Base):
    """RAG の応答の根拠（検索したチャンク）。応答を保存するときに一緒に保存する。

    チャンクへの外部キーは持たず、文書の名前とチャンクの文字列を写して保存する
    （文書を削除・登録し直しても、過去の応答の根拠が見られるようにするため）。
    """

    __tablename__ = "message_sources"

    message_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("messages.id"), primary_key=True)
    # 検索の順位（1 から）
    rank: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    # 文書を削除すると空にする
    document_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("documents.id", ondelete="SET NULL")
    )
    # 検索した時点の文書の名前
    document_name: Mapped[str] = mapped_column(String(DOCUMENT_NAME_MAX_LENGTH))
    # 検索した時点のチャンクの順番
    chunk_index: Mapped[int] = mapped_column(Integer)
    # 検索した時点のチャンクの文字列
    content: Mapped[str] = mapped_column(Text)
