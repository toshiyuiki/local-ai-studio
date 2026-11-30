"""RAG の会話の API（/api/projects/{project_id}/rag/conversations...）。

22_api_rag.md の「6.」。作り・決まりはチャットの会話（app/api/routes/conversations.py）と同じで、
kind が rag の会話だけを扱う（チャットの会話の ID は 404）。

共通の確認の順番：
1. ログインしている（401）
2. プロジェクトのメンバーで、アーカイブされていない（404。管理者も同じ）
3. プロジェクトで RAG が有効（403）
4. 会話がこのプロジェクトの自分の RAG の会話で、削除されていない（404）
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.api.conversation_common import (
    CONVERSATION_RESPONSES,
    RAG_SEND_MESSAGE_RESPONSE_DESCRIPTION,
    check_llm_model_allowed,
    conversation_not_found,
)
from app.api.conversation_stream import ConversationStreamResponse, NdjsonDocsResponse, start_reply
from app.api.deps import ConversationId, CurrentUser, DbSession, Ollama, feature_project
from app.api.errors import KNOWLEDGE_BASE_NOT_AVAILABLE_DETAIL
from app.api.rag_stream import RagReply
from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models import Conversation as ConversationRow
from app.models import Project
from app.models.chat import KIND_RAG
from app.schemas.chat import ChatMessageCreateRequest, ConversationUpdateRequest
from app.schemas.rag import (
    RagConversation,
    RagConversationCreateRequest,
    RagConversationDetail,
    RagMessage,
    RagStreamLine,
    RagStreamStart,
)
from app.services import conversations as conversations_service
from app.services import llm_models as llm_models_service
from app.services import rag as rag_service
from app.services.audit import AuditActor
from app.services.ollama import OllamaChatMessage

router = APIRouter(
    prefix="/projects/{project_id}/rag/conversations",
    tags=["rag"],
    responses={
        401: {"description": "ログインしていない"},
        403: {"description": "プロジェクトで RAG が無効"},
        404: {"description": "プロジェクトがない・参加していない・アーカイブされている"},
    },
)

# 使えないナレッジのとき（OpenAPI の 400 の説明）
_KNOWLEDGE_BASE_NOT_AVAILABLE_RESPONSE = {
    "description": "ナレッジがプロジェクトに割り当てられていない・アーカイブされている"
}


# RAG が有効なプロジェクト（無効なら 403。deps.py の feature_project）
RagProject = Annotated[Project, Depends(feature_project("rag"))]


def get_my_rag_conversation(
    conversation_id: ConversationId, project: RagProject, user: CurrentUser, db: DbSession
) -> ConversationRow:
    """このプロジェクトの自分の RAG の会話で、削除していないものを返す。なければ 404。"""
    conversation = conversations_service.get_conversation(
        db, project.id, user.id, conversation_id, KIND_RAG
    )
    if conversation is None:
        raise conversation_not_found()
    return conversation


MyRagConversation = Annotated[ConversationRow, Depends(get_my_rag_conversation)]


def _knowledge_base_not_available() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST, detail=KNOWLEDGE_BASE_NOT_AVAILABLE_DETAIL
    )


def _knowledge_base_id(conversation: ConversationRow) -> int:
    """RAG の会話のナレッジの ID（RAG の会話には、確認の制約で必ず入っている）。"""
    if conversation.knowledge_base_id is None:
        raise RuntimeError(f"RAG の会話（ID {conversation.id}）にナレッジがありません")
    return conversation.knowledge_base_id


def _to_rag_conversations(
    db: Session, conversations: list[ConversationRow]
) -> list[RagConversation]:
    """会話の行を、RAG の会話の情報にする（ナレッジの名前は今の名前）。"""
    knowledge_bases = rag_service.get_knowledge_bases(
        db, [_knowledge_base_id(c) for c in conversations]
    )
    return [
        RagConversation.from_conversation(c, knowledge_bases[_knowledge_base_id(c)])
        for c in conversations
    ]


def _to_rag_conversation(db: Session, conversation: ConversationRow) -> RagConversation:
    (result,) = _to_rag_conversations(db, [conversation])
    return result


@router.get("", response_model=list[RagConversation])
def list_rag_conversations(
    project: RagProject, user: CurrentUser, db: DbSession
) -> list[RagConversation]:
    """自分の RAG の会話の一覧（updated_at の新しい順）。"""
    conversations = conversations_service.list_conversations(db, project.id, user.id, KIND_RAG)
    return _to_rag_conversations(db, list(conversations))


@router.post(
    "",
    response_model=RagConversation,
    status_code=status.HTTP_201_CREATED,
    responses={400: _KNOWLEDGE_BASE_NOT_AVAILABLE_RESPONSE},
)
def create_rag_conversation(
    body: RagConversationCreateRequest, project: RagProject, user: CurrentUser, db: DbSession
) -> RagConversation:
    """RAG の会話を作る。

    ナレッジは、プロジェクトに割り当てた、アーカイブしていないもの（違えば 400）。
    タイトルは、最初のメッセージを送るまで null。
    """
    knowledge_base = rag_service.get_available_knowledge_base(
        db, project.id, body.knowledge_base_id
    )
    if knowledge_base is None:
        raise _knowledge_base_not_available()
    conversation = conversations_service.create_conversation(
        db, project.id, user, KIND_RAG, knowledge_base.id
    )
    return RagConversation.from_conversation(conversation, knowledge_base)


@router.get(
    "/{conversation_id}", response_model=RagConversationDetail, responses=CONVERSATION_RESPONSES
)
def get_rag_conversation(conversation: MyRagConversation, db: DbSession) -> RagConversationDetail:
    """会話の情報と、メッセージの一覧（古い順。応答には根拠を付ける）。"""
    messages = conversations_service.list_messages(db, conversation.id)
    sources = conversations_service.list_message_sources(db, [m.id for m in messages])
    return RagConversationDetail(
        **_to_rag_conversation(db, conversation).model_dump(),
        messages=[RagMessage.from_message(m, sources.get(m.id, [])) for m in messages],
    )


@router.patch(
    "/{conversation_id}", response_model=RagConversation, responses=CONVERSATION_RESPONSES
)
def update_rag_conversation(
    body: ConversationUpdateRequest,
    conversation: MyRagConversation,
    user: CurrentUser,
    db: DbSession,
) -> RagConversation:
    """会話のタイトルを変える。"""
    conversations_service.rename_conversation(db, user, conversation, body.title)
    return _to_rag_conversation(db, conversation)


@router.delete(
    "/{conversation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=CONVERSATION_RESPONSES,
)
def delete_rag_conversation(
    conversation: MyRagConversation, user: CurrentUser, db: DbSession
) -> Response:
    """会話を削除する（削除した日時を入れるだけで、データは残す。元に戻す API はない）。"""
    conversations_service.delete_conversation(db, user, conversation)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _check_before_send(
    db: Session, project_id: int, knowledge_base_id: int
) -> tuple[list[str], bool]:
    """送信の確認に使う値（許可している LLM と、会話のナレッジが今も使えるか）を読む。"""
    allowed = llm_models_service.project_llm_model_names(db, project_id)
    available = (
        rag_service.get_available_knowledge_base(db, project_id, knowledge_base_id) is not None
    )
    return allowed, available


def _save_user_message(
    project_id: int, actor: AuditActor, conversation_id: int, content: str, model: str
) -> tuple[RagStreamStart, list[OllamaChatMessage]]:
    """ユーザーのメッセージを、新しい DB のセッションで保存する（スレッドで実行する）。

    start の行と、Ollama に送る会話の内容（古い順。error の応答を除く）を返す。
    """
    with SessionLocal() as db:
        saved = conversations_service.add_user_message(
            db, project_id, actor, conversation_id, content, model, KIND_RAG
        )
        start = RagStreamStart(
            type="start",
            conversation=_to_rag_conversation(db, saved.conversation),
            user_message=RagMessage.from_message(saved.message),
        )
        history = [OllamaChatMessage(role=m.role, content=m.content) for m in saved.history]
        return start, history


@router.post(
    "/{conversation_id}/messages",
    # 実際には ConversationStreamResponse を返す。API ドキュメントに、各行の型（RagStreamLine）と
    # application/x-ndjson を載せるために指定する（frontend の型を作るため）
    response_model=RagStreamLine,
    response_class=NdjsonDocsResponse,
    response_description=RAG_SEND_MESSAGE_RESPONSE_DESCRIPTION,
    responses={
        400: {
            "description": (
                "プロジェクトで許可していないモデル、または会話のナレッジが使えなくなった"
            )
        },
        404: CONVERSATION_RESPONSES[404],
        409: {"description": "同じ会話で応答を作成中"},
    },
)
async def send_rag_message(
    body: ChatMessageCreateRequest,
    project: RagProject,
    user: CurrentUser,
    conversation: MyRagConversation,
    db: DbSession,
    ollama: Ollama,
) -> ConversationStreamResponse:
    """メッセージを送り、応答を NDJSON のストリーミングで返す。

    確認の順番はチャットと同じで、モデルの確認（400）の次に、ナレッジの確認（400）を加える。
    確認に通ったら、ユーザーのメッセージを保存してから 200 で送り始める。
    """
    # トランザクションを終えると読んだ行は期限切れになり、次に使うときに読み直されるため、
    # ID は先に取り出しておく
    project_id, conversation_id = project.id, conversation.id
    actor = AuditActor.of(user)
    knowledge_base_id = _knowledge_base_id(conversation)
    allowed, available = await run_in_threadpool(
        _check_before_send, db, project_id, knowledge_base_id
    )
    # ストリーミングの間、リクエストの DB のセッションが接続を持ち続けないよう、
    # ここでトランザクションを終える（以降の保存は、その時だけ新しいセッションを開く）
    await run_in_threadpool(db.rollback)
    check_llm_model_allowed(body.model, allowed)
    if not available:
        # 過去の会話は見られるが、続けて送れない
        raise _knowledge_base_not_available()
    embedding_model = get_settings().embedding_model

    async def prepare() -> RagReply:
        start, history = await run_in_threadpool(
            _save_user_message, project_id, actor, conversation_id, body.content, body.model
        )
        return RagReply(
            ollama,
            conversation_id,
            body.model,
            history,
            start,
            question=body.content,
            knowledge_base_id=knowledge_base_id,
            embedding_model=embedding_model,
        )

    return await start_reply(conversation_id, prepare)
