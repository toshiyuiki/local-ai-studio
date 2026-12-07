"""OllamaClient のテスト。httpx2 の MockTransport で Ollama の応答をまねる。"""

import json
from collections.abc import Callable
from datetime import UTC, datetime

import httpx2
import pytest

from app.services.ollama import (
    OLLAMA_TIMEOUT,
    OllamaChatError,
    OllamaChatMessage,
    OllamaChatUsage,
    OllamaClient,
    OllamaEmbedError,
    OllamaEmbedModelNotFoundError,
    OllamaModelNotFoundError,
    OllamaUnavailableError,
    create_http_client,
)
from tests.http_errors import broken_gzip_response, raise_too_many_redirects

# 接続の失敗でない httpx2 の例外を起こす応答（08_backend_additions.md の「9.」）
OTHER_HTTP_ERRORS = pytest.mark.parametrize(
    "handler",
    [broken_gzip_response, raise_too_many_redirects],
    ids=["decoding", "redirects"],
)

# 実際の Ollama（0.40.16）の /api/tags の応答の形（項目を一部省略）
TAGS_RESPONSE = {
    "models": [
        {
            "name": "qwen2.5:0.5b",
            "size": 397821319,
            "modified_at": "2026-11-12T14:24:15.973309866Z",
            "details": {"parameter_size": "494.03M"},
            "capabilities": ["completion", "tools"],
        },
        {
            "name": "granite-embedding:278m",
            "size": 562777301,
            "modified_at": "2026-11-12T14:28:18.260199866Z",
            "details": {"parameter_size": "277.45M"},
            "capabilities": ["embedding"],
        },
        {
            "name": "gemma3:270m",
            "size": 291554930,
            "modified_at": "2026-11-12T23:26:20+09:00",
            "details": {},
            "capabilities": ["completion"],
        },
    ]
}


def _client(handler: Callable[[httpx2.Request], httpx2.Response]) -> OllamaClient:
    http = httpx2.AsyncClient(
        base_url="http://ollama:11434", transport=httpx2.MockTransport(handler)
    )
    return OllamaClient(http)


def test_create_http_client() -> None:
    """接続先と、タイムアウト（接続 5 秒、読み込み 300 秒）を設定する。"""
    http = create_http_client("http://ollama:11434")

    assert str(http.base_url) == "http://ollama:11434"
    assert http.timeout == OLLAMA_TIMEOUT
    assert (http.timeout.connect, http.timeout.read) == (5.0, 300.0)


@pytest.mark.anyio
async def test_list_models() -> None:
    """LLM だけを名前の順に返す（埋め込み専用のモデルを除く）。"""
    requests: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        return httpx2.Response(200, json=TAGS_RESPONSE)

    models = await _client(handler).list_models()

    assert str(requests[0].url) == "http://ollama:11434/api/tags"
    assert [model.name for model in models] == ["gemma3:270m", "qwen2.5:0.5b"]
    gemma, qwen = models
    assert gemma.parameter_size is None
    assert gemma.modified_at == datetime(2026, 11, 12, 14, 26, 20, tzinfo=UTC)
    assert qwen.parameter_size == "494.03M"
    assert qwen.size == 397821319
    assert qwen.modified_at == datetime(2026, 11, 12, 14, 24, 15, 973309, tzinfo=UTC)


@pytest.mark.anyio
async def test_list_models_without_capabilities() -> None:
    """capabilities がないモデルは、LLM か分からないため除く。"""
    item = {"name": "old:1b", "size": 1, "modified_at": "2026-11-12T00:00:00Z"}

    models = await _client(lambda _: httpx2.Response(200, json={"models": [item]})).list_models()

    assert models == []


@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(500, json={"error": "internal"}),
        httpx2.Response(200, text="not json"),
        httpx2.Response(200, json={"unexpected": []}),
        httpx2.Response(200, json={"models": [{"name": "x", "capabilities": ["completion"]}]}),
    ],
    ids=["status-500", "not-json", "no-models", "missing-fields"],
)
@pytest.mark.anyio
async def test_list_models_error_response(response: httpx2.Response) -> None:
    """エラーの応答・想定しない形の応答は OllamaUnavailableError。"""
    with pytest.raises(OllamaUnavailableError):
        await _client(lambda _: response).list_models()


@pytest.mark.anyio
async def test_list_models_connect_error() -> None:
    """接続できなければ OllamaUnavailableError。"""

    def handler(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ConnectError("接続できません", request=request)

    with pytest.raises(OllamaUnavailableError):
        await _client(handler).list_models()


@pytest.mark.anyio
async def test_list_models_timeout() -> None:
    """タイムアウトしたら OllamaUnavailableError。"""

    def handler(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ReadTimeout("タイムアウト", request=request)

    with pytest.raises(OllamaUnavailableError):
        await _client(handler).list_models()


@OTHER_HTTP_ERRORS
@pytest.mark.anyio
async def test_list_models_other_http_error(
    handler: Callable[[httpx2.Request], httpx2.Response],
) -> None:
    """一覧では、接続の失敗でない httpx2 の例外も OllamaUnavailableError（08 の「9.」）。"""
    with pytest.raises(OllamaUnavailableError):
        await _client(handler).list_models()


@pytest.mark.anyio
async def test_list_models_item_not_object() -> None:
    """models の要素が JSON のオブジェクトでなければ OllamaUnavailableError。"""
    with pytest.raises(OllamaUnavailableError):
        await _client(lambda _: httpx2.Response(200, json={"models": ["x"]})).list_models()


# ---- チャット（/api/chat） ----

CHAT_MESSAGES = [
    OllamaChatMessage(role="user", content="こんにちは"),
    OllamaChatMessage(role="assistant", content="はい"),
    OllamaChatMessage(role="user", content="Docker とは"),
]


def _ndjson(*items: dict[str, object]) -> bytes:
    return "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in items).encode()


def _chunk(content: str) -> dict[str, object]:
    """実際の Ollama の /api/chat の途中の行の形（項目を一部省略）。"""
    return {
        "model": "qwen2.5:0.5b",
        "created_at": "2026-11-14T10:00:00.000000000Z",
        "message": {"role": "assistant", "content": content},
        "done": False,
    }


# 最後の行（done: true）
CHAT_DONE = {
    "model": "qwen2.5:0.5b",
    "created_at": "2026-11-14T10:00:01.000000000Z",
    "message": {"role": "assistant", "content": ""},
    "done": True,
    "done_reason": "stop",
}


async def _collect(client: OllamaClient) -> list[str]:
    return [chunk async for chunk in client.chat("qwen2.5:0.5b", CHAT_MESSAGES)]


@pytest.mark.anyio
async def test_chat() -> None:
    """会話を stream: true で送り、応答の続きの文字列を順に返す（空の文字列は返さない）。"""
    requests: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        body = _ndjson(_chunk("Docker"), _chunk(""), _chunk(" は"), _chunk("…"), CHAT_DONE)
        return httpx2.Response(200, content=body)

    chunks = await _collect(_client(handler))

    assert chunks == ["Docker", " は", "…"]
    (request,) = requests
    assert request.method == "POST"
    assert str(request.url) == "http://ollama:11434/api/chat"
    assert json.loads(request.content) == {
        "model": "qwen2.5:0.5b",
        "messages": [
            {"role": "user", "content": "こんにちは"},
            {"role": "assistant", "content": "はい"},
            {"role": "user", "content": "Docker とは"},
        ],
        "stream": True,
    }


@pytest.mark.anyio
async def test_chat_model_not_found() -> None:
    """Ollama が 404 を返したら OllamaModelNotFoundError。"""
    response = httpx2.Response(404, json={"error": "model 'x' not found"})

    with pytest.raises(OllamaModelNotFoundError):
        await _collect(_client(lambda _: response))


@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(500, json={"error": "internal"}),
        httpx2.Response(200, content=_ndjson(_chunk("途中"), {"error": "落ちました"})),
        httpx2.Response(200, content=b"not json\n"),
        httpx2.Response(200, content=_ndjson(_chunk("途中"))),
        httpx2.Response(200, content=b"[1, 2]\n"),
        httpx2.Response(200, content=_ndjson({"message": {"content": 1}, "done": False})),
    ],
    ids=["status-500", "error-line", "not-json", "no-done", "not-object", "content-not-str"],
)
@pytest.mark.anyio
async def test_chat_error_response(response: httpx2.Response) -> None:
    """エラーの応答・途中のエラー・想定しない形の応答は OllamaChatError。"""
    with pytest.raises(OllamaChatError):
        await _collect(_client(lambda _: response))


@pytest.mark.anyio
async def test_chat_error_after_chunks() -> None:
    """途中でエラーになっても、それまでの文字列は返している。"""
    received: list[str] = []
    body = _ndjson(_chunk("途中"), {"error": "落ちました"})
    client = _client(lambda _: httpx2.Response(200, content=body))

    with pytest.raises(OllamaChatError):
        async for chunk in client.chat("qwen2.5:0.5b", CHAT_MESSAGES):
            received.append(chunk)

    assert received == ["途中"]


@pytest.mark.parametrize(
    "error",
    [httpx2.ConnectError, httpx2.ReadTimeout, httpx2.ReadError, httpx2.RemoteProtocolError],
    ids=["connect", "timeout", "read-error", "peer-closed"],
)
@pytest.mark.anyio
async def test_chat_unavailable(error: type[httpx2.TransportError]) -> None:
    """接続できない・タイムアウト・通信が途切れたら OllamaUnavailableError。"""

    def handler(request: httpx2.Request) -> httpx2.Response:
        raise error("失敗", request=request)

    with pytest.raises(OllamaUnavailableError):
        await _collect(_client(handler))


@OTHER_HTTP_ERRORS
@pytest.mark.anyio
async def test_chat_other_http_error(
    handler: Callable[[httpx2.Request], httpx2.Response],
) -> None:
    """チャットでは、接続の失敗でない httpx2 の例外は OllamaChatError（08 の「9.」）。"""
    with pytest.raises(OllamaChatError):
        await _collect(_client(handler))


@pytest.mark.anyio
async def test_chat_close_midway() -> None:
    """途中でやめたら（aclose）、Ollama の応答を閉じる。"""
    closed: list[bool] = []

    class Stream(httpx2.AsyncByteStream):
        async def __aiter__(self):  # type: ignore[override]
            yield _ndjson(_chunk("一"))
            yield _ndjson(_chunk("二"))

        async def aclose(self) -> None:
            closed.append(True)

    client = _client(lambda _: httpx2.Response(200, stream=Stream()))
    chunks = client.chat("qwen2.5:0.5b", CHAT_MESSAGES)

    assert await anext(chunks) == "一"
    await chunks.aclose()  # type: ignore[attr-defined]

    assert closed == [True]


# ---- トークン数（24_api_usage_audit.md の「7.」） ----


@pytest.mark.anyio
async def test_chat_usage() -> None:
    """usage を渡すと、最後の行の prompt_eval_count・eval_count を入れる。"""
    done = {**CHAT_DONE, "prompt_eval_count": 26, "eval_count": 120}
    # 途中の行に数があっても使わない（最後の行の数だけを使う）
    midway = {**_chunk("はい"), "prompt_eval_count": 1, "eval_count": 2}
    body = _ndjson(midway, done)
    client = _client(lambda _: httpx2.Response(200, content=body))
    usage = OllamaChatUsage()

    chunks = [chunk async for chunk in client.chat("qwen2.5:0.5b", CHAT_MESSAGES, usage)]

    assert chunks == ["はい"]
    assert usage == OllamaChatUsage(prompt_tokens=26, completion_tokens=120)


@pytest.mark.anyio
async def test_chat_usage_set_before_last_content() -> None:
    """最後の行に文字列があっても、その文字列を返す前に数を入れている。"""
    done = {**CHAT_DONE, "message": {"content": "終"}, "prompt_eval_count": 5, "eval_count": 7}
    client = _client(lambda _: httpx2.Response(200, content=_ndjson(done)))
    usage = OllamaChatUsage()
    chunks = client.chat("qwen2.5:0.5b", CHAT_MESSAGES, usage)

    assert await anext(chunks) == "終"
    assert usage == OllamaChatUsage(prompt_tokens=5, completion_tokens=7)
    await chunks.aclose()  # type: ignore[attr-defined]


@pytest.mark.parametrize(
    ("counts", "expected"),
    [
        ({}, OllamaChatUsage()),
        ({"prompt_eval_count": 0, "eval_count": 3}, OllamaChatUsage(0, 3)),
        ({"prompt_eval_count": "26", "eval_count": 3.5}, OllamaChatUsage()),
        ({"prompt_eval_count": True, "eval_count": -1}, OllamaChatUsage()),
        ({"prompt_eval_count": 2**31 - 1, "eval_count": 2**31}, OllamaChatUsage(2**31 - 1, None)),
    ],
    ids=["missing", "zero", "not-int", "bool-negative", "too-large"],
)
@pytest.mark.anyio
async def test_chat_usage_invalid_counts(
    counts: dict[str, object], expected: OllamaChatUsage
) -> None:
    """数がない・正しくない値（整数でない・負・integer の列に入らない）は None。

    応答そのものはエラーにしない。
    """
    body = _ndjson(_chunk("はい"), {**CHAT_DONE, **counts})
    client = _client(lambda _: httpx2.Response(200, content=body))
    usage = OllamaChatUsage()

    chunks = [chunk async for chunk in client.chat("qwen2.5:0.5b", CHAT_MESSAGES, usage)]

    assert chunks == ["はい"]
    assert usage == expected


@pytest.mark.anyio
async def test_chat_usage_not_set_without_done() -> None:
    """最後の行が届かなかった（エラー）ときは、数を入れない。"""
    body = _ndjson({**_chunk("途中"), "prompt_eval_count": 1, "eval_count": 2})
    client = _client(lambda _: httpx2.Response(200, content=body))
    usage = OllamaChatUsage()

    with pytest.raises(OllamaChatError):
        async for _ in client.chat("qwen2.5:0.5b", CHAT_MESSAGES, usage):
            pass

    assert usage == OllamaChatUsage()


# ---- 埋め込み（22_api_rag.md の「2.」） ----


@pytest.mark.anyio
async def test_embed() -> None:
    """/api/embed にモデルと文字列を送り、embeddings を同じ順に返す。"""
    requests: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        return httpx2.Response(200, json={"model": "m", "embeddings": [[0.1, 2], [-1, 0.5]]})

    result = await _client(handler).embed("granite-embedding:278m", ["一", "二"])

    assert result == [[0.1, 2.0], [-1.0, 0.5]]
    assert len(requests) == 1
    assert requests[0].method == "POST"
    assert requests[0].url.path == "/api/embed"
    assert json.loads(requests[0].content) == {
        "model": "granite-embedding:278m",
        "input": ["一", "二"],
    }


@pytest.mark.anyio
async def test_embed_model_not_found() -> None:
    """モデルが Ollama にない（404）ときは OllamaEmbedModelNotFoundError。"""

    def handler(request: httpx2.Request) -> httpx2.Response:
        return httpx2.Response(404, json={"error": 'model "x" not found, try pulling it first'})

    with pytest.raises(OllamaEmbedModelNotFoundError):
        await _client(handler).embed("x", ["一"])


@pytest.mark.anyio
@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(500, json={"error": "失敗"}),
        httpx2.Response(200, text="JSON ではない"),
        httpx2.Response(200, json={"no_embeddings": []}),
        httpx2.Response(200, json={"embeddings": [[0.1]]}),  # 件数が違う
        httpx2.Response(200, json={"embeddings": [[0.1], "x"]}),
        httpx2.Response(200, json={"embeddings": [[0.1], []]}),
        httpx2.Response(200, json={"embeddings": [[0.1], ["a"]]}),
        httpx2.Response(200, json={"embeddings": [[0.1], [True]]}),
        httpx2.Response(200, json={"embeddings": [[0.1], [10**400]]}),  # float に入らない
        # NaN・Infinity（Python の json は読める。08 の「10.」）
        httpx2.Response(200, content=b'{"embeddings": [[0.1], [NaN]]}'),
        httpx2.Response(200, content=b'{"embeddings": [[0.1], [Infinity]]}'),
        httpx2.Response(200, content=b'{"embeddings": [[0.1], [-Infinity]]}'),
        httpx2.Response(200, content=b'{"embeddings": [[0.1], [1e400]]}'),
        httpx2.Response(200, json={"embeddings": [[0.1], [1e300]]}),  # float32 に入らない
        httpx2.Response(200, json={"embeddings": [[0.1], [-3.41e38]]}),
        # float32（DB）に丸めるとすべて 0（08 の「10.」）
        httpx2.Response(200, json={"embeddings": [[0.1], [0, 0]]}),
        httpx2.Response(200, json={"embeddings": [[0.1], [0.0, -0.0]]}),
        httpx2.Response(200, json={"embeddings": [[0.1], [1e-50, 1e-50]]}),
        httpx2.Response(200, json=[1, 2]),
    ],
)
async def test_embed_error_response(response: httpx2.Response) -> None:
    """エラーの応答・想定しない形の応答は OllamaEmbedError。"""
    with pytest.raises(OllamaEmbedError):
        await _client(lambda request: response).embed("m", ["一", "二"])


@pytest.mark.anyio
async def test_embed_accepts_one_non_zero_value() -> None:
    """1 つでも float32 で 0 にならない値（非正規化数を含む）があれば受け取る（08 の「10.」）。"""
    body = {"embeddings": [[0, 1e-45], [-0.0, -2]]}
    client = _client(lambda _: httpx2.Response(200, json=body))

    assert await client.embed("m", ["一", "二"]) == [[0.0, 1e-45], [0.0, -2.0]]


@pytest.mark.anyio
@pytest.mark.parametrize("error", [httpx2.ConnectError, httpx2.ReadTimeout])
async def test_embed_unavailable(error: type[httpx2.TransportError]) -> None:
    """接続できない・タイムアウトは OllamaUnavailableError。"""

    def handler(request: httpx2.Request) -> httpx2.Response:
        raise error("失敗", request=request)

    with pytest.raises(OllamaUnavailableError):
        await _client(handler).embed("m", ["一"])


@OTHER_HTTP_ERRORS
@pytest.mark.anyio
async def test_embed_other_http_error(
    handler: Callable[[httpx2.Request], httpx2.Response],
) -> None:
    """埋め込みでは、接続の失敗でない httpx2 の例外は OllamaEmbedError（08 の「9.」）。"""
    with pytest.raises(OllamaEmbedError):
        await _client(handler).embed("m", ["一"])
