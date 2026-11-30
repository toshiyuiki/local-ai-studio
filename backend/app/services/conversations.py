"""会話・メッセージの取得と保存（21_api_llm_chat.md の「5.」、31_data_llm_chat.md）。

会話は「プロジェクト × ユーザー」に保存し、本人だけが見られる。
チャットの会話（kind が chat）と RAG の会話（kind が rag）で共通に使い、種類は kind で選ぶ
（22_api_rag.md の「6.」。チャットの API は chat の会話だけ、RAG の API は rag の会話だけを扱う）。
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import Select, select, update
from sqlalchemy.orm import Session

from app.models import Conversation, Document, Message, MessageSource
from app.models.chat import (
    KIND_RAG,
    ROLE_ASSISTANT,
    ROLE_USER,
    STATUS_COMPLETED,
    STATUS_ERROR,
)
from app.services.audit import (
    CONVERSATION_CREATE_ACTIONS,
    CONVERSATION_DELETE_ACTIONS,
    CONVERSATION_UPDATE_ACTIONS,
    MESSAGE_SEND_ACTIONS,
    Actor,
    actor_user_id,
    record_audit,
)
from app.services.auth import now
from app.services.ollama import OllamaChatUsage
from app.services.rag import FoundSource

# 自動で付けるタイトルの長さ（これを超えたら切り、末尾に「…」を付ける）
AUTO_TITLE_LENGTH = 30
AUTO_TITLE_ELLIPSIS = "…"

# 改行・連続する空白
_WHITESPACE_PATTERN = re.compile(r"\s+")


def make_title(content: str) -> str:
    """最初のメッセージから、会話のタイトルを作る。

    改行・連続する空白を1つの空白にまとめ、前後の空白を除いて、先頭 30 文字。
    30 文字を超えたら末尾に「…」を付ける。
    """
    text = _WHITESPACE_PATTERN.sub(" ", content).strip()
    if len(text) > AUTO_TITLE_LENGTH:
        return text[:AUTO_TITLE_LENGTH] + AUTO_TITLE_ELLIPSIS
    return text


def list_conversations(
    db: Session, project_id: int, user_id: int, kind: str
) -> Sequence[Conversation]:
    """自分の会話（削除したものを除く。種類は kind）を、updated_at の新しい順に返す。"""
    return db.scalars(
        select(Conversation)
        .where(
            Conversation.project_id == project_id,
            Conversation.user_id == user_id,
            Conversation.kind == kind,
            Conversation.deleted_at.is_(None),
        )
        .order_by(Conversation.updated_at.desc(), Conversation.id.desc())
    ).all()


def _select_my_conversation(
    project_id: int, user_id: int, conversation_id: int, kind: str
) -> Select[tuple[Conversation]]:
    """このプロジェクトの自分の会話で、種類が kind の、削除していないものを選ぶ問い合わせ。"""
    return select(Conversation).where(
        Conversation.id == conversation_id,
        Conversation.project_id == project_id,
        Conversation.user_id == user_id,
        Conversation.kind == kind,
        Conversation.deleted_at.is_(None),
    )


def get_conversation(
    db: Session, project_id: int, user_id: int, conversation_id: int, kind: str
) -> Conversation | None:
    """このプロジェクトの自分の会話で、種類が kind の、削除していないものを返す。なければ None。"""
    return db.scalars(
        _select_my_conversation(project_id, user_id, conversation_id, kind)
    ).one_or_none()


def create_conversation(
    db: Session,
    project_id: int,
    actor: Actor,
    kind: str,
    knowledge_base_id: int | None = None,
) -> Conversation:
    """会話を作る（タイトルは、最初のメッセージを送るまで空）。会話は actor のものになる。

    RAG の会話（kind が rag）は、使うナレッジ（knowledge_base_id）を指定する。
    """
    created_at = now()
    conversation = Conversation(
        project_id=project_id,
        user_id=actor_user_id(actor),
        kind=kind,
        knowledge_base_id=knowledge_base_id,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(conversation)
    # 操作ログに作った会話の ID を入れるため、先にフラッシュする
    db.flush()
    record_audit(
        db,
        actor,
        CONVERSATION_CREATE_ACTIONS[kind],
        project_id=project_id,
        target_type="conversation",
        target_id=conversation.id,
        detail={"knowledge_base_id": knowledge_base_id} if kind == KIND_RAG else {},
    )
    db.commit()
    return conversation


def rename_conversation(
    db: Session, actor: Actor, conversation: Conversation, title: str
) -> Conversation:
    """会話のタイトルを変える。操作ログには、タイトルを入れない。"""
    conversation.title = title
    conversation.updated_at = now()
    record_audit(
        db,
        actor,
        CONVERSATION_UPDATE_ACTIONS[conversation.kind],
        project_id=conversation.project_id,
        target_type="conversation",
        target_id=conversation.id,
    )
    db.commit()
    return conversation


def delete_conversation(db: Session, actor: Actor, conversation: Conversation) -> None:
    """会話を削除する（削除した日時を入れるだけで、データは残す）。"""
    result = db.execute(
        update(Conversation)
        .where(Conversation.id == conversation.id, Conversation.deleted_at.is_(None))
        .values(deleted_at=now())
    )
    # 確かめたあとに、同時に来たリクエストが先に削除していたら（変えた行がなければ）記録しない
    if result.rowcount:
        record_audit(
            db,
            actor,
            CONVERSATION_DELETE_ACTIONS[conversation.kind],
            project_id=conversation.project_id,
            target_type="conversation",
            target_id=conversation.id,
        )
    db.commit()


def list_messages(db: Session, conversation_id: int) -> Sequence[Message]:
    """会話のメッセージを、古い順（id の順）に返す。"""
    return db.scalars(
        select(Message).where(Message.conversation_id == conversation_id).order_by(Message.id)
    ).all()


def list_message_sources(db: Session, message_ids: Sequence[int]) -> dict[int, list[MessageSource]]:
    """メッセージごとの根拠を、順位の順に返す（根拠がないメッセージは含めない）。"""
    sources: dict[int, list[MessageSource]] = {}
    if not message_ids:
        return sources
    rows = db.scalars(
        select(MessageSource)
        .where(MessageSource.message_id.in_(message_ids))
        .order_by(MessageSource.message_id, MessageSource.rank)
    ).all()
    for row in rows:
        sources.setdefault(row.message_id, []).append(row)
    return sources


@dataclass(frozen=True)
class SavedUserMessage:
    """ユーザーのメッセージを保存した結果。"""

    conversation: Conversation
    message: Message
    # Ollama に送る会話の内容（保存したメッセージを含む。古い順。error の応答を除く）
    history: list[Message]


def add_user_message(
    db: Session,
    project_id: int,
    actor: Actor,
    conversation_id: int,
    content: str,
    model: str,
    kind: str,
) -> SavedUserMessage:
    """ユーザーのメッセージを保存する。タイトルがなければ、内容から付ける。

    確認のあとに会話が削除されていたら ConversationNotFoundError。
    同じ会話への保存（削除など）と重ならないよう、会話の行をロックしてから保存する。
    送信の操作ログ（chat.message.send・rag.message.send）も、ここで一緒に記録する
    （応答が停止・エラーになっても、記録は残る。本文は記録しない）。
    """
    conversation = db.scalars(
        _select_my_conversation(
            project_id, actor_user_id(actor), conversation_id, kind
        ).with_for_update()
    ).one_or_none()
    if conversation is None:
        db.rollback()
        raise ConversationNotFoundError
    created_at = now()
    message = Message(
        conversation_id=conversation.id,
        role=ROLE_USER,
        content=content,
        model=model,
        status=STATUS_COMPLETED,
        created_at=created_at,
    )
    db.add(message)
    if conversation.title is None:
        conversation.title = make_title(content)
    conversation.updated_at = created_at
    detail: dict[str, object] = {"model": model}
    if kind == KIND_RAG:
        detail["knowledge_base_id"] = conversation.knowledge_base_id
    record_audit(
        db,
        actor,
        MESSAGE_SEND_ACTIONS[kind],
        project_id=project_id,
        target_type="conversation",
        target_id=conversation.id,
        detail=detail,
    )
    db.flush()
    history = [
        m
        for m in list_messages(db, conversation.id)
        if not (m.role == ROLE_ASSISTANT and m.status == STATUS_ERROR)
    ]
    db.commit()
    return SavedUserMessage(conversation=conversation, message=message, history=history)


def add_assistant_message(
    db: Session,
    conversation_id: int,
    content: str,
    model: str,
    status: str,
    sources: Sequence[FoundSource] = (),
    usage: OllamaChatUsage | None = None,
) -> Message:
    """応答を保存する（作り終わったとき・止めたとき・エラーのときに1回だけ）。

    RAG の応答は、根拠（sources。順位の順）も一緒に保存する。チャットの応答には根拠がない。
    トークン数（usage）は、完了した応答のときだけ入れる（停止・エラーの応答は空。
    34_data_usage_audit.md の「1.」）。
    会話の updated_at も更新する。応答の作成中に会話が削除されていても、保存する。
    """
    created_at = now()
    if status != STATUS_COMPLETED:
        usage = None
    message = Message(
        conversation_id=conversation_id,
        role=ROLE_ASSISTANT,
        content=content,
        model=model,
        status=status,
        created_at=created_at,
        prompt_tokens=usage.prompt_tokens if usage else None,
        completion_tokens=usage.completion_tokens if usage else None,
    )
    db.add(message)
    db.flush()
    existing = _lock_existing_documents(db, [s.document_id for s in sources if s.document_id])
    db.add_all(
        MessageSource(
            message_id=message.id,
            rank=rank,
            # 検索のあとに削除された文書は、削除したときと同じく空にする
            document_id=source.document_id if source.document_id in existing else None,
            document_name=source.document_name,
            chunk_index=source.chunk_index,
            content=source.content,
        )
        for rank, source in enumerate(sources, start=1)
    )
    conversation = db.get(Conversation, conversation_id)
    if conversation is not None:
        conversation.updated_at = created_at
    db.commit()
    return message


def _lock_existing_documents(db: Session, document_ids: Sequence[int]) -> set[int]:
    """document_ids のうち、今もある文書の ID を返す。

    保存が終わるまで削除されないよう、行を FOR KEY SHARE でロックする（外部キーの違反を防ぐ）。
    """
    if not document_ids:
        return set()
    return set(
        db.scalars(
            select(Document.id)
            .where(Document.id.in_(document_ids))
            .with_for_update(read=True, key_share=True)
        ).all()
    )


class ConversationNotFoundError(Exception):
    """会話がない（このプロジェクトの自分の会話でない・削除した）。"""
