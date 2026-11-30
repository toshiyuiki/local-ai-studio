"""テストで使う、Ollama の偽物（21_api_llm_chat.md の「7.」）。

API のテストでは、app.dependency_overrides で get_ollama_client をこの偽物に差し替える。
"""

import hashlib
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

import anyio

from app.models.knowledge import EMBEDDING_DIMENSIONS
from app.services.ollama import (
    OllamaChatMessage,
    OllamaChatUsage,
    OllamaEmbedModelNotFoundError,
    OllamaModel,
    OllamaModelNotFoundError,
    OllamaUnavailableError,
)


def ollama_model(name: str, parameter_size: str | None = "494.03M") -> OllamaModel:
    """テスト用の LLM の情報を作る。"""
    return OllamaModel(
        name=name,
        parameter_size=parameter_size,
        size=397821319,
        modified_at=datetime(2026, 11, 12, 14, 24, 15, tzinfo=UTC),
    )


@dataclass(frozen=True)
class ChatCall:
    """chat を呼んだときの引数（Ollama に送った内容を確かめるため）。"""

    model: str
    messages: list[OllamaChatMessage]


class FakeOllamaClient:
    """OllamaClient の偽物。返すモデル・応答と、エラーの状態を選べる。"""

    def __init__(self) -> None:
        self.models: list[OllamaModel] = []
        # True にすると、Ollama に接続できないときと同じく OllamaUnavailableError を投げる
        # （モデルの一覧、チャットの最初、埋め込み）
        self.unavailable = False
        # list_models を呼んだ回数（Ollama を呼ばないことを確かめるため）
        self.list_models_calls = 0

        # ---- チャット ----
        # 応答として、少しずつ返す文字列
        self.chat_chunks: list[str] = ["こんにちは", "。", "Docker は…"]
        # True にすると、モデルが Ollama にないとき（404）と同じく OllamaModelNotFoundError
        self.model_not_found = False
        # 最後の行（done: true）のトークン数（prompt_eval_count・eval_count）。
        # chat_chunks を最後まで返すときに、渡された usage に入れる（None は数がない行）
        self.chat_prompt_tokens: int | None = 26
        self.chat_completion_tokens: int | None = 120
        # 指定すると、chat_chunks を返したあとに、この例外を投げる（途中のエラー）
        self.chat_error: Exception | None = None
        # 指定すると、chat_chunks を返したあと、このイベントが来るまで待つ（応答に時間がかかる）
        self.chat_wait: anyio.Event | None = None
        # chat を呼んだときの引数
        self.chat_calls: list[ChatCall] = []
        # 応答を最後まで返したか。返す前に閉じられた・取り消された・エラーになったら chat_closed
        # （通信が切れたときに、Ollama への要求を止めたかを確かめるため）
        self.chat_finished = False
        self.chat_closed = False

        # ---- 埋め込み ----
        # 文字列ごとに返すベクトル（指定しない文字列は fake_embedding で決める）
        self.embeddings: dict[str, list[float]] = {}
        # True にすると、埋め込みのモデルが Ollama にないとき（404）と同じく
        # OllamaEmbedModelNotFoundError を投げる
        self.embed_model_not_found = False
        # 指定すると、埋め込みでこの例外を投げる
        self.embed_error: Exception | None = None
        # 指定すると、embed を呼んだときに、このイベントが来るまで待つ（埋め込みの途中を作るため）
        self.embed_wait: anyio.Event | None = None
        # embed を呼んだときの引数（モデル名と、送った文字列）
        self.embed_calls: list[tuple[str, list[str]]] = []

    async def list_models(self) -> list[OllamaModel]:
        self.list_models_calls += 1
        if self.unavailable:
            raise OllamaUnavailableError
        return sorted(self.models, key=lambda model: model.name)

    async def chat(
        self,
        model: str,
        messages: Sequence[OllamaChatMessage],
        usage: OllamaChatUsage | None = None,
    ) -> AsyncIterator[str]:
        self.chat_calls.append(ChatCall(model=model, messages=list(messages)))
        try:
            if self.unavailable:
                raise OllamaUnavailableError
            if self.model_not_found:
                raise OllamaModelNotFoundError
            for chunk in self.chat_chunks:
                # 実際の Ollama と同じく、1つずつ間を空けて返す
                await anyio.sleep(0)
                yield chunk
            if self.chat_wait is not None:
                await self.chat_wait.wait()
            if self.chat_error is not None:
                raise self.chat_error
            # 最後の行（done: true）を受け取ったときと同じく、トークン数を入れる
            if usage is not None:
                usage.prompt_tokens = self.chat_prompt_tokens
                usage.completion_tokens = self.chat_completion_tokens
            self.chat_finished = True
        finally:
            if not self.chat_finished:
                self.chat_closed = True

    async def embed(self, model: str, inputs: Sequence[str]) -> list[list[float]]:
        self.embed_calls.append((model, list(inputs)))
        if self.embed_wait is not None:
            await self.embed_wait.wait()
        if self.unavailable:
            raise OllamaUnavailableError
        if self.embed_model_not_found:
            raise OllamaEmbedModelNotFoundError
        if self.embed_error is not None:
            raise self.embed_error
        return [self.embeddings.get(text) or fake_embedding(text) for text in inputs]


def fake_embedding(text: str, dimensions: int = EMBEDDING_DIMENSIONS) -> list[float]:
    """文字列から決まる、偽物の埋め込み（同じ文字列なら同じベクトル）。"""
    digest = hashlib.sha256(text.encode()).digest()
    return [(digest[i % len(digest)] - 128) / 128 + (i % 7) / 100 for i in range(dimensions)]


def unit_vector(index: int, dimensions: int = EMBEDDING_DIMENSIONS) -> list[float]:
    """index の次元だけが 1 のベクトル（検索の順番を確かめるために使う）。"""
    vector = [0.0] * dimensions
    vector[index] = 1.0
    return vector
