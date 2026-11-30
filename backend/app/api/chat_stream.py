"""チャットの会話の送信の応答（NDJSON のストリーミング。21_api_llm_chat.md の「5.」）。

流れ・停止・error の扱いは、RAG と共通の StreamReply（app/api/conversation_stream.py）。
チャットは、Ollama に会話の履歴だけを送り（システムプロンプトは付けない）、応答に根拠を付けない。
"""

from collections.abc import Sequence

from pydantic import BaseModel

from app.api.conversation_stream import StreamReply
from app.db.session import SessionLocal
from app.schemas.chat import ChatMessage, ChatStreamDone, ChatStreamError, ChatStreamStart
from app.services import conversations as conversations_service
from app.services.ollama import OllamaChatMessage, OllamaChatUsage, OllamaClient


class ChatReply(StreamReply[ChatMessage]):
    """チャットの1回の送信の応答（システムプロンプトは付けない）。"""

    def __init__(
        self,
        ollama: OllamaClient,
        conversation_id: int,
        model: str,
        history: Sequence[OllamaChatMessage],
        start: ChatStreamStart,
    ) -> None:
        super().__init__(ollama, conversation_id, model, start)
        self._history = history

    def _chat_messages(self) -> Sequence[OllamaChatMessage]:
        return self._history

    def _save_message(self, content: str, status: str, usage: OllamaChatUsage) -> ChatMessage:
        with SessionLocal() as db:
            message = conversations_service.add_assistant_message(
                db, self._conversation_id, content, self._model, status, usage=usage
            )
            return ChatMessage.model_validate(message)

    def _done_line(self, message: ChatMessage) -> BaseModel:
        return ChatStreamDone(type="done", assistant_message=message)

    def _error_line(self, detail: str, message: ChatMessage) -> BaseModel:
        return ChatStreamError(type="error", detail=detail, assistant_message=message)
