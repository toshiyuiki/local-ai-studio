"""Ollama の呼び出し（21_api_llm_chat.md の「2.」、埋め込みは 22_api_rag.md の「2.」、
ファイルからの取り込み・削除は 21 の「9.」）。

API には get_ollama_client（app/api/deps.py）で渡す。テストでは偽物に差し替える。
"""

import json
import os
import re
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, BinaryIO

import anyio
import httpx2

from app.services.http_service import map_send_errors, parse_nonzero_vector

# 接続は 5 秒、次のデータまでの待ち時間は 300 秒
# （CPU でモデルを読み込む時間と、ほかの応答の順番待ちを含むため）
OLLAMA_TIMEOUT = httpx2.Timeout(300.0, connect=5.0)

# ファイルの取り込み（blob を送る・モデルを作る）の待ち時間：次のデータまで 600 秒
# （大きいファイルを送る・読み込むため。08_backend_additions.md の「15.」）
OLLAMA_IMPORT_TIMEOUT = httpx2.Timeout(600.0, connect=5.0)

# blob を送るときに、一度に読むファイルの大きさ（バイト）
BLOB_CHUNK_SIZE = 1024 * 1024

# Ollama のエラーのメッセージとして返す最大の文字数（21_api_llm_chat.md の「9.」）
OLLAMA_ERROR_MESSAGE_MAX_LENGTH = 500

# LLM として扱うモデルの機能（埋め込み専用のモデルを除くため）
COMPLETION_CAPABILITY = "completion"

# トークン数として受け取る最大の値（messages の列は integer のため）
TOKEN_COUNT_MAX = 2**31 - 1

# 秒の小数部分（Ollama はナノ秒の9桁で返すため、datetime で読める6桁までにする）
_FRACTION_PATTERN = re.compile(r"(\.\d{6})\d+")


@dataclass(frozen=True)
class OllamaModel:
    """Ollama にある LLM の情報。"""

    name: str
    parameter_size: str | None
    size: int
    modified_at: datetime


class OllamaUnavailableError(Exception):
    """Ollama に接続できない・タイムアウト（モデルの一覧では、Ollama がエラーを返したときも）。"""


class OllamaChatError(Exception):
    """チャットで、Ollama がエラーを返した・想定しない形の応答だった（接続できないときを除く）。"""


class OllamaModelNotFoundError(OllamaChatError):
    """チャットで、モデルが Ollama にない（Ollama が 404 を返した）。"""


class OllamaEmbedError(Exception):
    """埋め込みで、Ollama がエラーを返した・想定しない形の応答だった（接続できないときを除く）。"""


class OllamaEmbedModelNotFoundError(OllamaEmbedError):
    """埋め込みで、モデルが Ollama にない（Ollama が 404 を返した）。"""


class OllamaCreateError(Exception):
    """ファイルからモデルを作るときに、Ollama がエラーを返した。

    GGUF でないファイル・Ollama が受け付けない名前など。
    """

    def __init__(self, message: str) -> None:
        super().__init__(message)
        # Ollama のメッセージ（OLLAMA_ERROR_MESSAGE_MAX_LENGTH 文字まで）
        self.message = message


class OllamaDeleteNotFoundError(Exception):
    """削除するモデルが Ollama にない（Ollama が 404 を返した）。"""


@dataclass(frozen=True)
class OllamaChatMessage:
    """Ollama に送る会話の1件。"""

    role: str
    content: str


@dataclass
class OllamaChatUsage:
    """チャットの応答のトークン数（24_api_usage_audit.md の「7.」、34_data_usage_audit.md）。

    OllamaClient.chat に渡すと、最後の行（done: true）を受け取ったときに、その行の
    prompt_eval_count・eval_count を入れる。最後の行に数がない・正しくない値のときは None のまま。
    """

    # 応答を作るときに読んだトークン数（prompt_eval_count）
    prompt_tokens: int | None = None
    # 応答のトークン数（eval_count）
    completion_tokens: int | None = None


def create_http_client(base_url: str) -> httpx2.AsyncClient:
    """Ollama を呼ぶ HTTP クライアントを作る（起動時に1つ作り、終了時に閉じる）。"""
    return httpx2.AsyncClient(base_url=base_url, timeout=OLLAMA_TIMEOUT)


def _parse_datetime(value: str) -> datetime:
    """Ollama の日時（例：2026-11-12T14:24:15.973309866Z）を datetime にする。"""
    return datetime.fromisoformat(_FRACTION_PATTERN.sub(r"\1", value))


def _to_model(item: dict[str, object]) -> OllamaModel | None:
    """/api/tags の1件を OllamaModel にする。LLM でなければ None。"""
    capabilities = item.get("capabilities")
    if not isinstance(capabilities, list) or COMPLETION_CAPABILITY not in capabilities:
        return None
    details = item.get("details")
    parameter_size = details.get("parameter_size") if isinstance(details, dict) else None
    return OllamaModel(
        name=str(item["name"]),
        parameter_size=str(parameter_size) if parameter_size else None,
        size=int(str(item["size"])),
        modified_at=_parse_datetime(str(item["modified_at"])),
    )


class OllamaClient:
    """Ollama の API を呼ぶ。"""

    def __init__(self, http: httpx2.AsyncClient) -> None:
        self._http = http

    async def list_models(self) -> list[OllamaModel]:
        """Ollama にある LLM（埋め込み専用のモデルを除く）を、名前の順に返す。

        接続できない・タイムアウト・エラーの応答・想定しない形の応答は OllamaUnavailableError。
        """
        # 一覧は何でも OllamaUnavailableError にする（21_api_llm_chat.md）ため、
        # 送信の例外を分ける map_send_errors（08 の「10.」）は使わない
        try:
            response = await self._http.get("/api/tags")
            response.raise_for_status()
            items = response.json()["models"]
            models = [_to_model(item) for item in items]
        except (httpx2.HTTPError, ValueError, KeyError, TypeError, AttributeError) as error:
            raise OllamaUnavailableError from error
        return sorted((model for model in models if model is not None), key=lambda m: m.name)

    async def list_model_names(self) -> set[str]:
        """Ollama にある全部のモデル（埋め込み専用も含む）の名前を返す。

        取り込むときに、同じ名前のモデルがないかを確かめるために使う（21 の「9.」）。
        接続できない・タイムアウト・エラーの応答・想定しない形の応答は OllamaUnavailableError。
        """
        try:
            response = await self._http.get("/api/tags")
            response.raise_for_status()
            return {str(item["name"]) for item in response.json()["models"]}
        except (httpx2.HTTPError, ValueError, KeyError, TypeError) as error:
            raise OllamaUnavailableError from error

    async def has_blob(self, digest: str) -> bool:
        """Ollama に、その SHA-256（16 進数）の中身（blob）がすでにあるかを返す。

        接続できない・200 と 404 以外の応答は OllamaUnavailableError。
        """
        with map_send_errors(OllamaUnavailableError, OllamaUnavailableError):
            response = await self._http.head(f"/api/blobs/sha256:{digest}")
        if response.status_code == 404:
            return False
        if response.status_code != 200:
            raise OllamaUnavailableError
        return True

    async def push_blob(self, digest: str, path: Path) -> None:
        """ファイルの中身を、Ollama の blob として送る（少しずつ読み、メモリに全部を読まない）。

        - 接続できない・タイムアウト・成功でない応答（中身とハッシュが合わないなど）：
          OllamaUnavailableError
        - ファイルを読めない：OSError（そのまま通す）
        """
        # ファイルは送る前に開く（読めないときに、Ollama へ送り始めないため）
        file = anyio.wrap_file(await anyio.to_thread.run_sync(open_without_symlink, path))

        async def chunks() -> AsyncIterator[bytes]:
            while chunk := await file.read(BLOB_CHUNK_SIZE):
                yield chunk

        # 送り終えたとき・途中で失敗したときのどちらも、ここで閉じる
        try:
            with map_send_errors(OllamaUnavailableError, OllamaUnavailableError):
                response = await self._http.post(
                    f"/api/blobs/sha256:{digest}", content=chunks(), timeout=OLLAMA_IMPORT_TIMEOUT
                )
        finally:
            await file.aclose()
        if response.status_code not in (200, 201):
            raise OllamaUnavailableError

    async def create_model(self, name: str, file_name: str, digest: str) -> None:
        """送った blob から、モデルを作る（/api/create）。同じ名前があると Ollama は上書きする。

        - 接続できない・タイムアウト：OllamaUnavailableError
        - Ollama がエラー（{"error": "..."}）を返した：OllamaCreateError（Ollama のメッセージ）
        - そのほかの想定しない応答：OllamaUnavailableError
        """
        body = {"model": name, "files": {file_name: f"sha256:{digest}"}, "stream": False}
        with map_send_errors(OllamaUnavailableError, OllamaUnavailableError):
            response = await self._http.post(
                "/api/create", json=body, timeout=OLLAMA_IMPORT_TIMEOUT
            )
        if response.status_code == 200:
            return
        message = _error_message(response)
        if message is None:
            # {"error": "..."} でない応答（ゲートウェイのエラーなど）は、想定しない応答として扱う
            raise OllamaUnavailableError
        raise OllamaCreateError(message)

    async def delete_model(self, name: str) -> None:
        """モデルを Ollama から削除する（/api/delete）。

        - モデルがない（404）：OllamaDeleteNotFoundError
        - 接続できない・タイムアウト・そのほかのエラーの応答：OllamaUnavailableError
        """
        with map_send_errors(OllamaUnavailableError, OllamaUnavailableError):
            response = await self._http.request("DELETE", "/api/delete", json={"model": name})
        if response.status_code == 404:
            raise OllamaDeleteNotFoundError
        if response.status_code != 200:
            raise OllamaUnavailableError

    async def chat(
        self,
        model: str,
        messages: Sequence[OllamaChatMessage],
        usage: OllamaChatUsage | None = None,
    ) -> AsyncIterator[str]:
        """Ollama の /api/chat を stream: true で呼び、応答の続きの文字列を届くたびに返す。

        返ってくる NDJSON を1行ずつ読む。空の文字列は返さない。
        usage を渡すと、最後の行（done: true）のトークン数を入れる（最後の行が届かなければ
        入れない）。
        - 接続できない・タイムアウト・通信が途切れた：OllamaUnavailableError
        - モデルが Ollama にない（404）：OllamaModelNotFoundError
        - そのほかのエラーの応答・途中のエラー・想定しない形の応答・ほかの httpx2 の例外
          （応答の圧縮が壊れているなど。08_backend_additions.md の「9.」）：OllamaChatError

        呼び出し側が途中でやめたとき（aclose・キャンセル）は、Ollama への要求も閉じる
        （Ollama は接続が切れると、応答の作成を止める）。
        """
        body = {
            "model": model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "stream": True,
        }
        # 接続の失敗・タイムアウト・通信の途切れ（途中で接続を閉じた RemoteProtocolError も含む）は
        # OllamaUnavailableError、ほかの httpx2 の例外は OllamaChatError（08 の「9.」「10.」）
        with map_send_errors(OllamaUnavailableError, OllamaChatError):
            async with self._http.stream("POST", "/api/chat", json=body) as response:
                if response.status_code == 404:
                    raise OllamaModelNotFoundError
                if response.status_code != 200:
                    raise OllamaChatError
                done = False
                async for line in response.aiter_lines():
                    if not line.strip():
                        continue
                    data = _parse_chat_line(line)
                    done = data.get("done") is True
                    if done and usage is not None:
                        # 最後の行の文字列を返す前に入れる（返したあとに閉じられても残るよう）
                        usage.prompt_tokens = _token_count(data.get("prompt_eval_count"))
                        usage.completion_tokens = _token_count(data.get("eval_count"))
                    content = _chat_content(data)
                    if content:
                        yield content
                    if done:
                        break
                if not done:
                    # 最後の行（done: true）が届く前に終わった
                    raise OllamaChatError

    async def embed(self, model: str, inputs: Sequence[str]) -> list[list[float]]:
        """Ollama の /api/embed で、inputs のそれぞれの埋め込みを、同じ順に返す。

        - 接続できない・タイムアウト・通信が途切れた：OllamaUnavailableError
        - モデルが Ollama にない（404）：OllamaEmbedModelNotFoundError
        - そのほかのエラーの応答・想定しない形の応答（件数の違いなど）・ほかの httpx2 の例外
          （応答の圧縮が壊れているなど。08_backend_additions.md の「9.」）：OllamaEmbedError

        次元（ベクトルの長さ）の確認は呼び出し側で行う。512 トークンを超える入力は、
        Ollama が後ろを切り捨てる（/api/embed の既定の動き。22_api_rag.md の「2.」）。
        """
        texts = list(inputs)
        with map_send_errors(OllamaUnavailableError, OllamaEmbedError):
            response = await self._http.post("/api/embed", json={"model": model, "input": texts})
        if response.status_code == 404:
            raise OllamaEmbedModelNotFoundError
        if response.status_code != 200:
            raise OllamaEmbedError
        try:
            embeddings = response.json()["embeddings"]
        except (ValueError, KeyError, TypeError) as error:
            raise OllamaEmbedError from error
        if not isinstance(embeddings, list) or len(embeddings) != len(texts):
            raise OllamaEmbedError
        return [_to_vector(item) for item in embeddings]


def open_without_symlink(path: Path) -> BinaryIO:
    """ファイルを読むために開く。シンボリックリンクはたどらない（OSError）。

    取り込みのファイルの一覧を作ったあとに、リンクへ差し替えられても、
    フォルダの外のファイルを読まないようにする（21_api_llm_chat.md の「9.」）。
    """
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    return os.fdopen(fd, "rb")


def _error_message(response: httpx2.Response) -> str | None:
    """Ollama のエラーの応答（{"error": "..."}）のメッセージ（500 文字まで）。読めなければ None。"""
    try:
        message = response.json()["error"]
    except (ValueError, KeyError, TypeError):
        return None
    if not isinstance(message, str) or not message.strip():
        return None
    return message[:OLLAMA_ERROR_MESSAGE_MAX_LENGTH]


def _to_vector(item: object) -> list[float]:
    """/api/embed の embeddings の1件を、数の配列にする。

    空・数でない・有限でない（NaN・Infinity・float に入らないほど大きい整数）・float32 に
    入らない値があれば OllamaEmbedError（08_backend_additions.md の「10.」）。pgvector は
    これらを保存・検索できない。
    float32（DB）に丸めるとすべて 0 になるときも OllamaEmbedError（コサイン距離が NaN になり、
    検索で並べられないため。image-embedder の特徴と同じ決まり）。
    """
    if not isinstance(item, list) or not item:
        raise OllamaEmbedError
    return parse_nonzero_vector(item, OllamaEmbedError)


def _parse_chat_line(line: str) -> dict[str, Any]:
    """/api/chat の NDJSON の1行を読む。

    例：{"message": {"role": "assistant", "content": "こん"}, "done": false}
    最後の行：{"message": {...}, "done": true, "prompt_eval_count": 26, "eval_count": 120, ...}
    途中でエラーになると {"error": "..."} が届く。それと、JSON のオブジェクトでない行は
    OllamaChatError。
    """
    try:
        data = json.loads(line)
    except ValueError as error:
        raise OllamaChatError from error
    if not isinstance(data, dict) or "error" in data:
        raise OllamaChatError
    return data


def _chat_content(data: dict[str, Any]) -> str:
    """/api/chat の1行の、応答の続きの文字列（ない行は空）。文字列でなければ OllamaChatError。"""
    message = data.get("message")
    content = message.get("content") if isinstance(message, dict) else None
    if content is not None and not isinstance(content, str):
        raise OllamaChatError
    return content or ""


def _token_count(value: object) -> int | None:
    """最後の行のトークン数（prompt_eval_count・eval_count）を読む。

    0 以上の整数（integer の列に入る範囲）でなければ None（数が分からないものとして扱い、
    応答そのものはエラーにしない）。
    """
    # bool は int の一種のため、別に除く
    if isinstance(value, bool) or not isinstance(value, int):
        return None
    if not 0 <= value <= TOKEN_COUNT_MAX:
        return None
    return value
