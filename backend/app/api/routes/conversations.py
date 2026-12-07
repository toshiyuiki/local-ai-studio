"""会話（チャット）の API（/api/projects/{project_id}/conversations...）。

21_api_llm_chat.md の「5.」。kind が chat の会話だけを扱う（RAG の会話は一覧に出さず、
RAG の会話の ID は 404。22_api_rag.md の「6.」）。

共通の確認の順番：
1. ログインしている（401）
2. プロジェクトのメンバーで、アーカイブされていない（404。管理者も同じ）
3. プロジェクトでチャットが有効（403）
4. 会話がこのプロジェクトの自分のチャットの会話で、削除されていない
   （404。ほかのユーザーの会話も 404）
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Response, status
from fastapi.concurrency import run_in_threadpool

from app.api.chat_stream import ChatReply
from app.api.conversation_common import (
    CONVERSATION_RESPONSES,
    SEND_MESSAGE_RESPONSE_DESCRIPTION,
    check_llm_model_allowed,
    conversation_not_found,
)
from app.api.conversation_stream import ConversationStreamResponse, NdjsonDocsResponse, start_reply
from app.api.deps import ConversationId, CurrentUser, DbSession, Ollama, feature_project
from app.db.session import SessionLocal
from app.models import Conversation as ConversationRow
from app.models import Project
from app.models.chat import KIND_CHAT
from app.schemas.chat import (
    ChatMessage,
    ChatMessageCreateRequest,
    ChatStreamLine,
    ChatStreamStart,
    Conversation,
    ConversationCreateRequest,
    ConversationDetail,
    ConversationUpdateRequest,
)
from app.services import conversations as conversations_service
from app.services import llm_models as llm_models_service
from app.services.audit import AuditActor
from app.services.ollama import OllamaChatMessage

router = APIRouter(
    prefix="/projects/{project_id}/conversations",
    tags=["chat"],
    responses={
        401: {"description": "ログインしていない"},
        403: {"description": "プロジェクトでチャットが無効"},
        404: {"description": "プロジェクトがない・参加していない・アーカイブされている"},
    },
)


# チャットが有効なプロジェクト（無効なら 403。deps.py の feature_project）
ChatProject = Annotated[Project, Depends(feature_project("chat"))]


def get_my_conversation(
    conversation_id: ConversationId, project: ChatProject, user: CurrentUser, db: DbSession
) -> ConversationRow:
    """このプロジェクトの自分のチャットの会話で、削除していないものを返す。なければ 404。"""
    conversation = conversations_service.get_conversation(
        db, project.id, user.id, conversation_id, KIND_CHAT
    )
    if conversation is None:
        raise conversation_not_found()
    return conversation


MyConversation = Annotated[ConversationRow, Depends(get_my_conversation)]


@router.get("", response_model=list[Conversation])
def list_conversations(
    project: ChatProject, user: CurrentUser, db: DbSession
) -> list[Conversation]:
    """自分のチャットの会話の一覧（updated_at の新しい順）。"""
    return [
        Conversation.model_validate(conversation)
        for conversation in conversations_service.list_conversations(
            db, project.id, user.id, KIND_CHAT
        )
    ]


@router.post("", response_model=Conversation, status_code=status.HTTP_201_CREATED)
def create_conversation(
    body: ConversationCreateRequest, project: ChatProject, user: CurrentUser, db: DbSession
) -> Conversation:
    """会話を作る（本文は {}）。タイトルは、最初のメッセージを送るまで null。"""
    conversation = conversations_service.create_conversation(db, project.id, user, KIND_CHAT)
    return Conversation.model_validate(conversation)


@router.get(
    "/{conversation_id}", response_model=ConversationDetail, responses=CONVERSATION_RESPONSES
)
def get_conversation(conversation: MyConversation, db: DbSession) -> ConversationDetail:
    """会話の情報と、メッセージの一覧（古い順）。"""
    messages = conversations_service.list_messages(db, conversation.id)
    return ConversationDetail(
        **Conversation.model_validate(conversation).model_dump(),
        messages=[ChatMessage.model_validate(message) for message in messages],
    )


@router.patch("/{conversation_id}", response_model=Conversation, responses=CONVERSATION_RESPONSES)
def update_conversation(
    body: ConversationUpdateRequest, conversation: MyConversation, user: CurrentUser, db: DbSession
) -> Conversation:
    """会話のタイトルを変える。"""
    conversations_service.rename_conversation(db, user, conversation, body.title)
    return Conversation.model_validate(conversation)


@router.delete(
    "/{conversation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=CONVERSATION_RESPONSES,
)
def delete_conversation(conversation: MyConversation, user: CurrentUser, db: DbSession) -> Response:
    """会話を削除する（削除した日時を入れるだけで、データは残す。元に戻す API はない）。"""
    conversations_service.delete_conversation(db, user, conversation)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _save_user_message(
    project_id: int, actor: AuditActor, conversation_id: int, content: str, model: str
) -> conversations_service.SavedUserMessage:
    """ユーザーのメッセージを、新しい DB のセッションで保存する（スレッドで実行する）。"""
    with SessionLocal() as db:
        return conversations_service.add_user_message(
            db, project_id, actor, conversation_id, content, model, KIND_CHAT
        )


@router.post(
    "/{conversation_id}/messages",
    # 実際には ConversationStreamResponse を返す。API ドキュメントに、各行の型（ChatStreamLine）と
    # application/x-ndjson を載せるために指定する（frontend の型を作るため）
    response_model=ChatStreamLine,
    response_class=NdjsonDocsResponse,
    response_description=SEND_MESSAGE_RESPONSE_DESCRIPTION,
    responses={
        400: {"description": "プロジェクトで許可していないモデル"},
        404: CONVERSATION_RESPONSES[404],
        409: {"description": "同じ会話で応答を作成中"},
    },
)
async def send_message(
    body: ChatMessageCreateRequest,
    project: ChatProject,
    user: CurrentUser,
    conversation: MyConversation,
    db: DbSession,
    ollama: Ollama,
) -> ConversationStreamResponse:
    """メッセージを送り、応答を NDJSON のストリーミングで返す。

    確認（422・400・409）に通ったら、ユーザーのメッセージを保存してから 200 で送り始める。
    以降のエラーは、HTTP ステータスではなく error の行で知らせる。
    DB は同期版のため、スレッドで実行する（08_backend_additions.md の「2.」）。
    """
    # トランザクションを終えると読んだ行は期限切れになり、次に使うときに読み直されるため、
    # ID は先に取り出しておく
    project_id, conversation_id = project.id, conversation.id
    actor = AuditActor.of(user)
    allowed = await run_in_threadpool(llm_models_service.project_llm_model_names, db, project_id)
    # ストリーミングの間、リクエストの DB のセッションが接続を持ち続けないよう、
    # ここでトランザクションを終える（以降の保存は、その時だけ新しいセッションを開く）
    await run_in_threadpool(db.rollback)
    check_llm_model_allowed(body.model, allowed)

    async def prepare() -> ChatReply:
        saved = await run_in_threadpool(
            _save_user_message, project_id, actor, conversation_id, body.content, body.model
        )
        return ChatReply(
            ollama,
            conversation_id,
            body.model,
            # Ollama に送る会話の内容（古い順。error の応答を除く。システムプロンプトは付けない）
            [OllamaChatMessage(role=m.role, content=m.content) for m in saved.history],
            ChatStreamStart(
                type="start",
                conversation=Conversation.model_validate(saved.conversation),
                user_message=ChatMessage.model_validate(saved.message),
            ),
        )

    return await start_reply(conversation_id, prepare)
