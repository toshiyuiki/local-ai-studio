"""RAG の会話の API（/api/projects/{project_id}/rag/conversations...）の型。

型の名前は、frontend の型（types.gen.ts）の名前になる（22_api_rag.md の「8.」の表）。
チャットと同じ形のもの（タイトルの変更・送信のリクエスト、delta の行）は app/schemas/chat.py の
型を共通に使う。
"""

from collections.abc import Sequence
from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, RootModel

from app.db.base import BIGINT_MAX
from app.models import Conversation, KnowledgeBase, Message
from app.models import MessageSource as MessageSourceRow
from app.schemas.chat import ChatMessage, ChatStreamDelta


class RagConversationKnowledgeBase(BaseModel):
    """RAG の会話で使うナレッジ。

    割り当てを外したり、アーカイブしたりしても返す（名前は今の名前）。
    """

    id: int
    name: str


class RagConversation(BaseModel):
    """RAG の会話の情報（チャットの会話の情報に knowledge_base を加えたもの）。"""

    id: int
    # 最初のメッセージを送る前は null（画面は「新しい会話」と表示する）
    title: str | None
    knowledge_base: RagConversationKnowledgeBase
    created_at: datetime
    # 作成・タイトルの変更・最後のメッセージの保存の日時
    updated_at: datetime

    @classmethod
    def from_conversation(cls, conversation: Conversation, knowledge_base: KnowledgeBase) -> Self:
        """会話の行と、会話のナレッジの行から作る。"""
        return cls(
            id=conversation.id,
            title=conversation.title,
            knowledge_base=RagConversationKnowledgeBase(
                id=knowledge_base.id, name=knowledge_base.name
            ),
            created_at=conversation.created_at,
            updated_at=conversation.updated_at,
        )


class MessageSource(BaseModel):
    """応答の根拠（検索したチャンク。検索した時点の文書名と文字列）。"""

    model_config = ConfigDict(from_attributes=True)

    # 検索の順位（1 から）
    rank: int
    # 文書を削除したあとは null
    document_id: int | None
    document_name: str
    chunk_index: int
    content: str


class RagMessage(ChatMessage):
    """RAG のメッセージの情報（チャットのメッセージの情報に sources を加えたもの）。

    ユーザーのメッセージと、根拠がない応答（検索の前にエラーになったなど）は空の配列。
    """

    sources: list[MessageSource]

    @classmethod
    def from_message(cls, message: Message, sources: Sequence[MessageSourceRow] = ()) -> Self:
        """メッセージの行と、根拠の行（順位の順）から作る。"""
        return cls(
            **ChatMessage.model_validate(message).model_dump(),
            sources=[MessageSource.model_validate(source) for source in sources],
        )


class RagConversationDetail(RagConversation):
    """RAG の会話の情報と、メッセージの一覧（古い順）。"""

    messages: list[RagMessage]


class RagConversationCreateRequest(BaseModel):
    """RAG の会話の作成のリクエスト。"""

    # プロジェクトに割り当てた、アーカイブしていないナレッジ（違えば 400）
    knowledge_base_id: int = Field(ge=1, le=BIGINT_MAX)


# ---- ストリーミングの行（NDJSON。1行に1つの JSON） ----


class RagStreamStart(BaseModel):
    """最初に1回。保存したユーザーのメッセージと、タイトルを付けたあとの会話の情報。"""

    type: Literal["start"]
    conversation: RagConversation
    user_message: RagMessage


class RagStreamSources(BaseModel):
    """検索で見つかったチャンク（0件なら空の配列）。質問の埋め込みに失敗したときは送らない。"""

    type: Literal["sources"]
    sources: list[MessageSource]


class RagStreamDone(BaseModel):
    """最後に1回。保存した応答のメッセージ（status は completed。根拠を含む）。"""

    type: Literal["done"]
    assistant_message: RagMessage


class RagStreamError(BaseModel):
    """応答を作れなかったとき、done の代わりに最後に1回。

    それまでに届いた応答を status: error で保存したもの（根拠を探した後なら根拠も）を
    assistant_message に入れる。
    """

    type: Literal["error"]
    detail: str
    assistant_message: RagMessage


class RagStreamLine(
    RootModel[
        Annotated[
            RagStreamStart | RagStreamSources | ChatStreamDelta | RagStreamDone | RagStreamError,
            Field(discriminator="type"),
        ]
    ]
):
    """ストリーミングの1行（OpenAPI に載せて、frontend の型を作るために使う）。"""
