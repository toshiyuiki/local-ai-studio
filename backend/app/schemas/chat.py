"""会話（チャット）の API（/api/projects/{project_id}/conversations...）の型。

型の名前は、frontend の型（types.gen.ts）の名前になる（21_api_llm_chat.md の「5.」の表）。
"""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, RootModel

from app.models.chat import CONVERSATION_TITLE_MAX_LENGTH
from app.schemas.validators import reject_nul

# 送るメッセージの最大の長さ
CHAT_MESSAGE_MAX_LENGTH = 10000


def _reject_blank(value: str) -> str:
    """空白だけの文字列を拒む（422）。"""
    if not value.strip():
        raise ValueError("空白だけのメッセージは送れません")
    return value


ConversationTitle = Annotated[
    str,
    Field(min_length=1, max_length=CONVERSATION_TITLE_MAX_LENGTH),
    AfterValidator(reject_nul),
]
ChatMessageContent = Annotated[
    str,
    Field(min_length=1, max_length=CHAT_MESSAGE_MAX_LENGTH),
    AfterValidator(reject_nul),
    AfterValidator(_reject_blank),
]


class Conversation(BaseModel):
    """会話の情報。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    # 最初のメッセージを送る前は null（画面は「新しい会話」と表示する）
    title: str | None
    created_at: datetime
    # 作成・タイトルの変更・最後のメッセージの保存の日時
    updated_at: datetime


class ChatMessage(BaseModel):
    """メッセージの情報。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    role: Literal["user", "assistant"]
    content: str
    # 送信のときに選んだモデル（ユーザーのメッセージにも同じ値を入れる）
    model: str
    # ユーザーのメッセージは常に completed
    status: Literal["completed", "interrupted", "error"]
    created_at: datetime


class ConversationDetail(Conversation):
    """会話の情報と、メッセージの一覧（古い順）。"""

    messages: list[ChatMessage]


class ConversationCreateRequest(BaseModel):
    """会話の作成のリクエスト（項目なし。本文は {}）。"""


class ConversationUpdateRequest(BaseModel):
    """会話の変更のリクエスト（タイトル）。前後の空白は除かない。"""

    title: ConversationTitle


class ChatMessageCreateRequest(BaseModel):
    """メッセージの送信のリクエスト。"""

    content: ChatMessageContent
    # プロジェクトで許可している LLM のどれか（違えば 400）
    model: str


# ---- ストリーミングの行（NDJSON。1行に1つの JSON） ----


class ChatStreamStart(BaseModel):
    """最初に1回。保存したユーザーのメッセージと、タイトルを付けたあとの会話の情報。"""

    type: Literal["start"]
    conversation: Conversation
    user_message: ChatMessage


class ChatStreamDelta(BaseModel):
    """応答の続きの文字列（空の文字列は送らない）。"""

    type: Literal["delta"]
    content: str


class ChatStreamDone(BaseModel):
    """最後に1回。保存した応答のメッセージ（status は completed）。"""

    type: Literal["done"]
    assistant_message: ChatMessage


class ChatStreamError(BaseModel):
    """Ollama のエラーで応答を作れなかったとき、done の代わりに最後に1回。

    それまでに届いた応答を status: error で保存したものを assistant_message に入れる。
    """

    type: Literal["error"]
    detail: str
    assistant_message: ChatMessage


class ChatStreamLine(
    RootModel[
        Annotated[
            ChatStreamStart | ChatStreamDelta | ChatStreamDone | ChatStreamError,
            Field(discriminator="type"),
        ]
    ]
):
    """ストリーミングの1行（OpenAPI に載せて、frontend の型を作るために使う）。"""
