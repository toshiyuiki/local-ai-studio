"""メッセージの送信の応答（NDJSON のストリーミング）を作る処理（21_api_llm_chat.md の「5.」）。

チャットと RAG（22_api_rag.md の「6.」）で共通に使う。

- Ollama から届いた文字列を delta の行で送り、作り終わったら応答を1回だけ保存する
- 画面が通信を切ったときは、Ollama への要求も止め、それまでの応答を interrupted で保存する
- ストリーミングの間は DB の接続を持たず、保存のときだけ新しいセッションを開いて、
  スレッドで実行する（08_backend_additions.md の「2.」）
- 同じ会話への送信は、応答を作り終わるまで 409 にする（replying_conversations）

チャットと RAG で違うところ（行の型、応答の保存、Ollama に送る内容、Ollama を呼ぶ前の処理）は、
StreamReply を継承したクラスで決める（チャットは app/api/chat_stream.py の ChatReply、
RAG は app/api/rag_stream.py の RagReply）。
"""

import logging
from abc import ABC, abstractmethod
from collections.abc import AsyncGenerator, Awaitable, Callable, Sequence
from contextlib import aclosing
from typing import Any

import anyio
from fastapi import HTTPException, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel
from starlette.types import Receive, Scope, Send

from app.api.conversation_common import conversation_not_found
from app.api.errors import (
    CHAT_REPLY_FAILED_DETAIL,
    OLLAMA_MODEL_NOT_FOUND_DETAIL,
    OLLAMA_UNAVAILABLE_DETAIL,
    REPLY_IN_PROGRESS_DETAIL,
)
from app.models.chat import STATUS_COMPLETED, STATUS_ERROR, STATUS_INTERRUPTED
from app.schemas.chat import ChatStreamDelta
from app.services import conversations as conversations_service
from app.services.ollama import (
    OllamaChatError,
    OllamaChatMessage,
    OllamaChatUsage,
    OllamaClient,
    OllamaModelNotFoundError,
    OllamaUnavailableError,
)

logger = logging.getLogger(__name__)

NDJSON_MEDIA_TYPE = "application/x-ndjson"


class ReplyingConversations:
    """応答を作成中の会話（同じ会話への送信を 409 にするため）。

    backend のメモリで覚える（Uvicorn は1プロセスで動かすため）。
    イベントループの中だけで使うため、ロックは使わない（確認と追加の間に await を挟まない）。
    チャットと RAG の会話は同じテーブルの ID なので、1つにまとめて覚える。
    """

    def __init__(self) -> None:
        self._ids: set[int] = set()

    def try_add(self, conversation_id: int) -> bool:
        """作成中として登録する。すでに作成中なら False。"""
        if conversation_id in self._ids:
            return False
        self._ids.add(conversation_id)
        return True

    def remove(self, conversation_id: int) -> None:
        """作成中の登録を外す（登録がなくても何もしない）。"""
        self._ids.discard(conversation_id)

    def __contains__(self, conversation_id: object) -> bool:
        return conversation_id in self._ids


replying_conversations = ReplyingConversations()


def _line(item: BaseModel) -> str:
    """NDJSON の1行にする。"""
    return item.model_dump_json() + "\n"


class ReplyFailedError(Exception):
    """Ollama の chat を呼ぶ前の処理（RAG の質問の埋め込みなど）で、応答を作れなくなった。

    detail は error の行の detail にする。
    """

    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


class StreamReply[M: BaseModel](ABC):
    """1回の送信の応答を作り、保存する（チャットと RAG で共通の流れ）。

    lines() で NDJSON の行を返す。最後に必ず finish() を呼ぶ（ConversationStreamResponse が呼ぶ）。
    M は、保存した応答のメッセージの型（チャットは ChatMessage、RAG は RagMessage）。
    """

    def __init__(
        self, ollama: OllamaClient, conversation_id: int, model: str, start: BaseModel
    ) -> None:
        self._ollama = ollama
        self._conversation_id = conversation_id
        self._model = model
        self._start = start
        # Ollama から届いた応答の文字列
        self._parts: list[str] = []
        # 応答を保存したか（保存を始めたか）。1回だけ保存するため
        self._saved = False
        # 応答のトークン数（Ollama の最後の行を受け取ったときに入る。完了した応答だけ保存する）
        self._usage = OllamaChatUsage()

    async def _before_chat(self) -> Sequence[BaseModel]:
        """Ollama の chat を呼ぶ前の処理。返した行を、start の次に送る（既定は何もしない）。

        応答を作れなくなったときは ReplyFailedError（または Ollama の例外）を投げる。
        """
        return ()

    @abstractmethod
    def _chat_messages(self) -> Sequence[OllamaChatMessage]:
        """Ollama に送る会話の内容。"""

    @abstractmethod
    def _save_message(self, content: str, status: str, usage: OllamaChatUsage) -> M:
        """応答を、新しい DB のセッションで保存し、メッセージの情報を返す（スレッドで実行する）。

        usage（トークン数）は、完了した応答のときだけ保存される（add_assistant_message で決める）。
        """

    @abstractmethod
    def _done_line(self, message: M) -> BaseModel:
        """done の行。"""

    @abstractmethod
    def _error_line(self, detail: str, message: M) -> BaseModel:
        """error の行。"""

    async def lines(self) -> AsyncGenerator[str]:
        """start → （_before_chat の行）→ delta… → done（または error）の行を返す。"""
        yield _line(self._start)
        try:
            for item in await self._before_chat():
                yield _line(item)
            async with aclosing(
                self._ollama.chat(self._model, self._chat_messages(), self._usage)
            ) as chunks:
                async for chunk in chunks:
                    if not chunk:
                        continue
                    self._parts.append(chunk)
                    # delta の行はチャットと RAG で同じ形のため、チャットの型を使う
                    yield _line(ChatStreamDelta(type="delta", content=chunk))
        except ReplyFailedError as error:
            detail = error.detail
        except OllamaUnavailableError:
            detail = OLLAMA_UNAVAILABLE_DETAIL
        except OllamaModelNotFoundError:
            detail = OLLAMA_MODEL_NOT_FOUND_DETAIL.format(model=self._model)
        except OllamaChatError:
            detail = CHAT_REPLY_FAILED_DETAIL
        except Exception:
            # 想定しないエラーも、応答を作れなかったこととして保存し、画面に知らせる
            logger.exception("応答の作成で、想定しないエラーが発生しました")
            detail = CHAT_REPLY_FAILED_DETAIL
        else:
            message = await self._save(STATUS_COMPLETED)
            yield _line(self._done_line(message))
            return
        # それまでに届いた応答を、error で保存する（空でも保存する）
        message = await self._save(STATUS_ERROR)
        yield _line(self._error_line(detail, message))

    async def _save(self, status: str) -> M:
        """応答を保存する。通信が切れて取り消されている最中でも、保存を最後まで行う。"""
        self._saved = True
        with anyio.CancelScope(shield=True):
            return await run_in_threadpool(
                self._save_message, "".join(self._parts), status, self._usage
            )

    async def finish(self) -> None:
        """ストリーミングが終わったときの後処理（取り消しの最中でも呼べるよう、中で守る）。

        まだ保存していなければ（画面が通信を切ったなど）、それまでの応答を interrupted で保存する。
        保存できてもできなくても、作成中の登録を外す。
        """
        try:
            if not self._saved:
                await self._save(STATUS_INTERRUPTED)
        except Exception:
            logger.exception("止めた応答の保存で、エラーが発生しました")
        finally:
            replying_conversations.remove(self._conversation_id)


class NdjsonDocsResponse(JSONResponse):
    """API ドキュメント（OpenAPI）で、送信の応答の形式を application/x-ndjson と示すための型。

    実際の応答は ConversationStreamResponse で返す（API が Response を返すと、こちらは使われない）。
    """

    media_type = NDJSON_MEDIA_TYPE


class ConversationStreamResponse(StreamingResponse):
    """送信の応答（NDJSON のストリーミング。チャットと RAG で共通）。

    StreamingResponse は、画面が通信を切ると行の送信を取り消すが、行を作る処理（非同期の
    ジェネレーター）を閉じるとは限らない。そのため、終わったら必ずジェネレーターを閉じて
    Ollama への要求を止め、StreamReply.finish() で応答の保存と作成中の登録の解除を行う。
    """

    media_type = NDJSON_MEDIA_TYPE

    def __init__(self, reply: StreamReply[Any]) -> None:
        self._lines = reply.lines()
        self._reply = reply
        super().__init__(self._lines, media_type=NDJSON_MEDIA_TYPE)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            # 取り消しの最中でも、後処理を最後まで行う
            with anyio.CancelScope(shield=True):
                try:
                    await self._lines.aclose()
                finally:
                    await self._reply.finish()


async def start_reply(
    conversation_id: int, prepare: Callable[[], Awaitable[StreamReply[Any]]]
) -> ConversationStreamResponse:
    """作成中の確認（409）のあと、prepare（ユーザーのメッセージの保存と、応答の準備）を行い、
    ストリーミングの応答を返す（チャットと RAG で共通）。

    - 同じ会話で応答を作成中なら 409
    - prepare で、確認のあとに会話が削除されていたこと（ConversationNotFoundError）が分かったら 404
    - 失敗したときは作成中の登録を外す。ストリーミングを始めたら、外すのは
      ConversationStreamResponse
    """
    # 確認と登録の間に await を挟まない（同時に来た送信の両方が通らないようにする）
    if not replying_conversations.try_add(conversation_id):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=REPLY_IN_PROGRESS_DETAIL)
    try:
        reply = await prepare()
    except conversations_service.ConversationNotFoundError:
        # 確認のあとに、会話が削除された
        replying_conversations.remove(conversation_id)
        raise conversation_not_found() from None
    except BaseException:
        replying_conversations.remove(conversation_id)
        raise
    # 登録の解除は、ストリーミングの終わり（ConversationStreamResponse）で必ず行う
    return ConversationStreamResponse(reply)
