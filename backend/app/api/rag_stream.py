"""RAG の会話の送信の応答（NDJSON のストリーミング。22_api_rag.md の「6.」）。

流れ・停止・error の扱いはチャットと同じ（app/api/conversation_stream.py の StreamReply）。
違うところ：

- Ollama の chat を呼ぶ前に、質問を埋め込み、会話のナレッジのチャンクから近い順に4件を探して、
  sources の行を送る。埋め込みに失敗したら、sources の行を送らずに error の行で終わる
- Ollama に送る内容の先頭に、探したチャンクを入れたシステムプロンプトを置く
- 応答と一緒に、根拠（探したチャンク）を保存する（停止・エラーのときも、探した後なら保存する）
"""

from collections.abc import Sequence

from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from app.api.conversation_stream import ReplyFailedError, StreamReply
from app.api.errors import CHAT_REPLY_FAILED_DETAIL
from app.db.session import SessionLocal
from app.schemas.rag import (
    MessageSource,
    RagMessage,
    RagStreamDone,
    RagStreamError,
    RagStreamSources,
    RagStreamStart,
)
from app.services import conversations as conversations_service
from app.services import rag as rag_service
from app.services.embedding import EMBEDDING_MODEL_NOT_FOUND_MESSAGE, has_embedding_dimensions
from app.services.ollama import (
    OllamaChatMessage,
    OllamaChatUsage,
    OllamaClient,
    OllamaEmbedError,
    OllamaEmbedModelNotFoundError,
)
from app.services.rag import FoundSource

# システムプロンプトの役割
SYSTEM_ROLE = "system"


def _search(knowledge_base_id: int, embedding: list[float]) -> list[FoundSource]:
    """新しい DB のセッションで、ナレッジのチャンクを探す（スレッドで実行する）。"""
    with SessionLocal() as db:
        return rag_service.search_chunks(db, knowledge_base_id, embedding)


def to_message_sources(sources: Sequence[FoundSource]) -> list[MessageSource]:
    """探したチャンクを、根拠の型（順位は 1 から）にする。"""
    return [
        MessageSource(
            rank=rank,
            document_id=source.document_id,
            document_name=source.document_name,
            chunk_index=source.chunk_index,
            content=source.content,
        )
        for rank, source in enumerate(sources, start=1)
    ]


class RagReply(StreamReply[RagMessage]):
    """RAG の会話の1回の送信の応答。"""

    def __init__(
        self,
        ollama: OllamaClient,
        conversation_id: int,
        model: str,
        history: Sequence[OllamaChatMessage],
        start: RagStreamStart,
        question: str,
        knowledge_base_id: int,
        embedding_model: str,
    ) -> None:
        super().__init__(ollama, conversation_id, model, start)
        self._history = history
        # 検索に使う、今回のユーザーのメッセージ（過去のやりとりは検索に使わない）
        self._question = question
        self._knowledge_base_id = knowledge_base_id
        self._embedding_model = embedding_model
        # 今回探したチャンク（順位の順）。探す前は空
        self._sources: list[FoundSource] = []

    async def _before_chat(self) -> Sequence[BaseModel]:
        """質問を埋め込み、近いチャンクを探して、sources の行を返す。

        Ollama に接続できないときは OllamaUnavailableError のまま投げる（StreamReply が扱う）。
        """
        try:
            (embedding,) = await self._ollama.embed(self._embedding_model, [self._question])
        except OllamaEmbedModelNotFoundError:
            raise ReplyFailedError(
                EMBEDDING_MODEL_NOT_FOUND_MESSAGE.format(model=self._embedding_model)
            ) from None
        except OllamaEmbedError:
            raise ReplyFailedError(CHAT_REPLY_FAILED_DETAIL) from None
        if not has_embedding_dimensions(embedding):
            # 列の次元と違うと、距離を計算できない
            raise ReplyFailedError(CHAT_REPLY_FAILED_DETAIL)
        self._sources = await run_in_threadpool(_search, self._knowledge_base_id, embedding)
        return [RagStreamSources(type="sources", sources=to_message_sources(self._sources))]

    def _chat_messages(self) -> Sequence[OllamaChatMessage]:
        # 先頭にシステムプロンプト（今回探したチャンクだけを入れる）。そのあとに会話の履歴
        system = OllamaChatMessage(
            role=SYSTEM_ROLE, content=rag_service.build_system_prompt(self._sources)
        )
        return [system, *self._history]

    def _save_message(self, content: str, status: str, usage: OllamaChatUsage) -> RagMessage:
        with SessionLocal() as db:
            message = conversations_service.add_assistant_message(
                db, self._conversation_id, content, self._model, status, self._sources, usage
            )
            sources = conversations_service.list_message_sources(db, [message.id])
            return RagMessage.from_message(message, sources.get(message.id, []))

    def _done_line(self, message: RagMessage) -> BaseModel:
        return RagStreamDone(type="done", assistant_message=message)

    def _error_line(self, detail: str, message: RagMessage) -> BaseModel:
        return RagStreamError(type="error", detail=detail, assistant_message=message)
