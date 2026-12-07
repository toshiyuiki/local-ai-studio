"""OllamaClient のファイルからの取り込み・削除のテスト（21_api_llm_chat.md の「9.」）。

httpx2 の MockTransport で Ollama の応答をまねる。
"""

import json
from collections.abc import Callable
from pathlib import Path

import httpx2
import pytest

from app.services.ollama import (
    OLLAMA_ERROR_MESSAGE_MAX_LENGTH,
    OLLAMA_IMPORT_TIMEOUT,
    OllamaClient,
    OllamaCreateError,
    OllamaDeleteNotFoundError,
    OllamaUnavailableError,
)

DIGEST = "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db"


def _client(handler: Callable[[httpx2.Request], httpx2.Response]) -> OllamaClient:
    http = httpx2.AsyncClient(
        base_url="http://ollama:11434", transport=httpx2.MockTransport(handler)
    )
    return OllamaClient(http)


def _raise_connect_error(request: httpx2.Request) -> httpx2.Response:
    raise httpx2.ConnectError("接続できません", request=request)


# ---- list_model_names ----


@pytest.mark.anyio
async def test_list_model_names_includes_embedding_models() -> None:
    """埋め込み専用のモデルも含めて、全部の名前を返す（同じ名前の確かめに使う）。"""
    tags = {
        "models": [
            {"name": "qwen2.5:0.5b", "capabilities": ["completion"]},
            {"name": "granite-embedding:278m", "capabilities": ["embedding"]},
            {"name": "old:latest"},
        ]
    }

    def handler(request: httpx2.Request) -> httpx2.Response:
        assert request.url.path == "/api/tags"
        return httpx2.Response(200, json=tags)

    names = await _client(handler).list_model_names()

    assert names == {"qwen2.5:0.5b", "granite-embedding:278m", "old:latest"}


@pytest.mark.anyio
@pytest.mark.parametrize(
    "handler",
    [
        _raise_connect_error,
        lambda request: httpx2.Response(500, json={"error": "壊れた"}),
        lambda request: httpx2.Response(200, json={"models": [{"size": 1}]}),
        lambda request: httpx2.Response(200, text="JSON でない"),
    ],
    ids=["connect", "500", "no-name", "not-json"],
)
async def test_list_model_names_unavailable(
    handler: Callable[[httpx2.Request], httpx2.Response],
) -> None:
    """接続できない・エラー・想定しない形の応答は OllamaUnavailableError。"""
    with pytest.raises(OllamaUnavailableError):
        await _client(handler).list_model_names()


# ---- has_blob ----


@pytest.mark.anyio
@pytest.mark.parametrize(("status_code", "expected"), [(200, True), (404, False)])
async def test_has_blob(status_code: int, expected: bool) -> None:
    """HEAD /api/blobs/sha256:<ハッシュ> が 200 ならある、404 ならない。"""

    def handler(request: httpx2.Request) -> httpx2.Response:
        assert request.method == "HEAD"
        assert request.url.path == f"/api/blobs/sha256:{DIGEST}"
        return httpx2.Response(status_code)

    assert await _client(handler).has_blob(DIGEST) is expected


@pytest.mark.anyio
@pytest.mark.parametrize(
    "handler",
    [_raise_connect_error, lambda request: httpx2.Response(500)],
    ids=["connect", "500"],
)
async def test_has_blob_unavailable(handler: Callable[[httpx2.Request], httpx2.Response]) -> None:
    """接続できない・200 と 404 以外は OllamaUnavailableError。"""
    with pytest.raises(OllamaUnavailableError):
        await _client(handler).has_blob(DIGEST)


# ---- push_blob ----


@pytest.mark.anyio
@pytest.mark.parametrize("status_code", [200, 201])
async def test_push_blob_sends_file(tmp_path: Path, status_code: int) -> None:
    """ファイルの中身をそのまま送る。取り込み用の待ち時間（600 秒）を使う。"""
    path = tmp_path / "model.gguf"
    content = b"GGUF" + bytes(range(256)) * 9000  # 少しずつ読む大きさ（1MB）より大きくする
    path.write_bytes(content)
    received: list[bytes] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        assert request.method == "POST"
        assert request.url.path == f"/api/blobs/sha256:{DIGEST}"
        assert request.extensions["timeout"] == OLLAMA_IMPORT_TIMEOUT.as_dict()
        received.append(request.read())
        return httpx2.Response(status_code)

    await _client(handler).push_blob(DIGEST, path)

    assert received == [content]


@pytest.mark.anyio
async def test_push_blob_missing_file(tmp_path: Path) -> None:
    """ファイルを読めなければ OSError のまま通し、Ollama には送らない。"""
    calls: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(request)
        return httpx2.Response(201)

    with pytest.raises(OSError):
        await _client(handler).push_blob(DIGEST, tmp_path / "ない.gguf")
    assert calls == []


@pytest.mark.anyio
async def test_push_blob_does_not_follow_symlink(tmp_path: Path) -> None:
    """シンボリックリンクはたどらず OSError にし、Ollama には送らない。"""
    target = tmp_path / "outside.gguf"
    target.write_bytes(b"GGUF")
    link = tmp_path / "link.gguf"
    link.symlink_to(target)
    calls: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(request)
        return httpx2.Response(201)

    with pytest.raises(OSError):
        await _client(handler).push_blob(DIGEST, link)
    assert calls == []


@pytest.mark.anyio
@pytest.mark.parametrize(
    "handler",
    [_raise_connect_error, lambda request: httpx2.Response(400, json={"error": "合わない"})],
    ids=["connect", "400"],
)
async def test_push_blob_unavailable(
    tmp_path: Path, handler: Callable[[httpx2.Request], httpx2.Response]
) -> None:
    """接続できない・成功でない応答（中身とハッシュが合わないなど）は OllamaUnavailableError。"""
    path = tmp_path / "model.gguf"
    path.write_bytes(b"GGUF")

    with pytest.raises(OllamaUnavailableError):
        await _client(handler).push_blob(DIGEST, path)


# ---- create_model ----


@pytest.mark.anyio
async def test_create_model() -> None:
    """/api/create に、名前と、ファイル名とハッシュの組を stream: false で送る。"""
    bodies: list[object] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        assert request.method == "POST"
        assert request.url.path == "/api/create"
        assert request.extensions["timeout"] == OLLAMA_IMPORT_TIMEOUT.as_dict()
        bodies.append(json.loads(request.content))
        return httpx2.Response(200, json={"status": "success"})

    await _client(handler).create_model("qwen:latest", "qwen.gguf", DIGEST)

    assert bodies == [
        {"model": "qwen:latest", "files": {"qwen.gguf": f"sha256:{DIGEST}"}, "stream": False}
    ]


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("response", "message"),
    [
        (
            httpx2.Response(500, json={"error": "unsupported file type [104 101 108 108]"}),
            "unsupported file type [104 101 108 108]",
        ),
        (httpx2.Response(400, json={"error": "invalid model name"}), "invalid model name"),
        (
            httpx2.Response(500, json={"error": "あ" * 600}),
            "あ" * OLLAMA_ERROR_MESSAGE_MAX_LENGTH,
        ),
    ],
    ids=["not-gguf", "bad-name", "long"],
)
async def test_create_model_error(response: httpx2.Response, message: str) -> None:
    """Ollama のエラーは OllamaCreateError。

    メッセージは 500 文字まで。
    """
    with pytest.raises(OllamaCreateError) as raised:
        await _client(lambda request: response).create_model("qwen:latest", "q.gguf", DIGEST)

    assert raised.value.message == message


@pytest.mark.anyio
@pytest.mark.parametrize(
    "handler",
    [
        _raise_connect_error,
        lambda request: httpx2.Response(502, text="Bad Gateway"),
        lambda request: httpx2.Response(400, json={"error": "  "}),
        lambda request: httpx2.Response(500, json={"message": "違う形"}),
    ],
    ids=["connect", "not-json", "blank", "no-error"],
)
async def test_create_model_unavailable(
    handler: Callable[[httpx2.Request], httpx2.Response],
) -> None:
    """接続できない・{"error": "..."} でない応答は OllamaUnavailableError。"""
    with pytest.raises(OllamaUnavailableError):
        await _client(handler).create_model("qwen:latest", "q.gguf", DIGEST)


# ---- delete_model ----


@pytest.mark.anyio
async def test_delete_model() -> None:
    """DELETE /api/delete に、モデルの名前を送る。"""
    bodies: list[object] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        assert request.method == "DELETE"
        assert request.url.path == "/api/delete"
        bodies.append(json.loads(request.content))
        return httpx2.Response(200)

    await _client(handler).delete_model("hf.co/user/model:Q4_K_M")

    assert bodies == [{"model": "hf.co/user/model:Q4_K_M"}]


@pytest.mark.anyio
async def test_delete_model_not_found() -> None:
    """Ollama が 404 を返したら OllamaDeleteNotFoundError。"""
    response = httpx2.Response(404, json={"error": "model 'x' not found"})

    with pytest.raises(OllamaDeleteNotFoundError):
        await _client(lambda request: response).delete_model("x:latest")


@pytest.mark.anyio
@pytest.mark.parametrize(
    "handler",
    [_raise_connect_error, lambda request: httpx2.Response(500)],
    ids=["connect", "500"],
)
async def test_delete_model_unavailable(
    handler: Callable[[httpx2.Request], httpx2.Response],
) -> None:
    """接続できない・404 以外のエラーは OllamaUnavailableError。"""
    with pytest.raises(OllamaUnavailableError):
        await _client(handler).delete_model("x:latest")
