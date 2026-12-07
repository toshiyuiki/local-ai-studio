"""ComfyUIClient のテスト。httpx2 の MockTransport で ComfyUI の応答をまねる。"""

import json
from collections.abc import Awaitable, Callable

import httpx2
import pytest

from app.services.comfyui import (
    COMFYUI_CLIENT_ID,
    COMFYUI_TIMEOUT,
    ComfyUIClient,
    ComfyUIError,
    ComfyUIImage,
    ComfyUIPromptResult,
    ComfyUIUnavailableError,
    create_http_client,
)
from tests.http_errors import broken_gzip_response, raise_too_many_redirects

# 接続の失敗でない httpx2 の例外を起こす応答（08_backend_additions.md の「9.」）
OTHER_HTTP_ERRORS = pytest.mark.parametrize(
    "handler",
    [broken_gzip_response, raise_too_many_redirects],
    ids=["decoding", "redirects"],
)


def _client(handler: Callable[[httpx2.Request], httpx2.Response]) -> ComfyUIClient:
    http = httpx2.AsyncClient(
        base_url="http://comfyui:8188", transport=httpx2.MockTransport(handler)
    )
    return ComfyUIClient(http)


def test_create_http_client() -> None:
    """接続先と、タイムアウト（接続 5 秒、読み込み 30 秒）を設定する。"""
    http = create_http_client("http://comfyui:8188")

    assert str(http.base_url) == "http://comfyui:8188"
    assert http.timeout == COMFYUI_TIMEOUT
    assert (http.timeout.connect, http.timeout.read) == (5.0, 30.0)


# 一覧の関数と、ComfyUI のパス
LISTS = pytest.mark.parametrize(
    ("method", "path"),
    [
        ("list_checkpoints", "/models/checkpoints"),
        ("list_loras", "/models/loras"),
        ("list_text_encoders", "/models/text_encoders"),
    ],
    ids=["checkpoints", "loras", "text_encoders"],
)


def _list(client: ComfyUIClient, method: str) -> Awaitable[list[str]]:
    return getattr(client, method)()


@LISTS
@pytest.mark.anyio
async def test_list(method: str, path: str) -> None:
    """ComfyUI のファイル名の配列を、名前の順に返す。"""
    requests: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        return httpx2.Response(200, json=["v1-5.safetensors", "sub/a.safetensors"])

    names = await _list(_client(handler), method)

    assert str(requests[0].url) == f"http://comfyui:8188{path}"
    assert names == ["sub/a.safetensors", "v1-5.safetensors"]


@LISTS
@pytest.mark.anyio
async def test_list_empty(method: str, path: str) -> None:
    """ファイルがなければ空の配列。"""
    names = await _list(_client(lambda _: httpx2.Response(200, json=[])), method)

    assert names == []


@LISTS
@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(404, text="Not Found"),
        httpx2.Response(500, json={"error": "internal"}),
        httpx2.Response(200, text="not json"),
        httpx2.Response(200, json={"names": []}),
        httpx2.Response(200, json=["a.safetensors", 1]),
    ],
    ids=["status-404", "status-500", "not-json", "not-list", "not-string"],
)
@pytest.mark.anyio
async def test_list_error_response(method: str, path: str, response: httpx2.Response) -> None:
    """エラーの応答・想定しない形の応答は ComfyUIUnavailableError。"""
    with pytest.raises(ComfyUIUnavailableError):
        await _list(_client(lambda _: response), method)


@LISTS
@pytest.mark.parametrize(
    "error",
    [httpx2.ConnectError, httpx2.ReadTimeout],
    ids=["connect-error", "timeout"],
)
@pytest.mark.anyio
async def test_list_transport_error(
    method: str, path: str, error: type[httpx2.TransportError]
) -> None:
    """接続できない・タイムアウトは ComfyUIUnavailableError。"""

    def handler(request: httpx2.Request) -> httpx2.Response:
        raise error("失敗", request=request)

    with pytest.raises(ComfyUIUnavailableError):
        await _list(_client(handler), method)


@LISTS
@OTHER_HTTP_ERRORS
@pytest.mark.anyio
async def test_list_other_http_error(
    method: str, path: str, handler: Callable[[httpx2.Request], httpx2.Response]
) -> None:
    """一覧では、接続の失敗でない httpx2 の例外も ComfyUIUnavailableError（08 の「9.」）。"""
    with pytest.raises(ComfyUIUnavailableError):
        await _list(_client(handler), method)


# ---- 生成の依頼・履歴の確認・画像の取り出し・取り消し・履歴の後片付け ----

WORKFLOW = {"1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "a"}}}
IMAGE = ComfyUIImage(filename="ComfyUI_temp_00001_.png", subfolder="", type="temp")

# 一覧以外の呼び出し（呼ぶ関数）
CALLS = pytest.mark.parametrize(
    "call",
    [
        lambda client: client.queue_prompt(WORKFLOW),
        lambda client: client.get_history("p1"),
        lambda client: client.get_image(IMAGE),
        lambda client: client.get_audio(IMAGE),
        lambda client: client.cancel("p1"),
        lambda client: client.delete_history("p1"),
    ],
    ids=["queue_prompt", "get_history", "get_image", "get_audio", "cancel", "delete_history"],
)


def _recording_client(
    requests: list[httpx2.Request], response: httpx2.Response | None = None
) -> ComfyUIClient:
    """受け取ったリクエストを requests に記録し、response（省略したら 200）を返すクライアント。"""

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        return response or httpx2.Response(200)

    return _client(handler)


@pytest.mark.anyio
async def test_queue_prompt() -> None:
    """POST /prompt にワークフローと client_id を送り、prompt_id を返す。"""
    requests: list[httpx2.Request] = []
    response = httpx2.Response(200, json={"prompt_id": "abc-123", "number": 1, "node_errors": {}})

    prompt_id = await _recording_client(requests, response).queue_prompt(WORKFLOW)

    assert prompt_id == "abc-123"
    assert requests[0].method == "POST"
    assert str(requests[0].url) == "http://comfyui:8188/prompt"
    assert json.loads(requests[0].content) == {"prompt": WORKFLOW, "client_id": COMFYUI_CLIENT_ID}


@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(400, json={"error": {"type": "prompt_outputs_failed_validation"}}),
        httpx2.Response(500, text="error"),
        httpx2.Response(200, text="not json"),
        httpx2.Response(200, json={"number": 1}),
        httpx2.Response(200, json={"prompt_id": 1}),
        httpx2.Response(200, json={"prompt_id": ""}),
        httpx2.Response(200, json={"prompt_id": "x" * 65}),
        httpx2.Response(200, json=["abc"]),
    ],
    ids=[
        "status-400",
        "status-500",
        "not-json",
        "no-prompt-id",
        "not-string",
        "empty",
        "too-long",
        "not-object",
    ],
)
@pytest.mark.anyio
async def test_queue_prompt_error_response(response: httpx2.Response) -> None:
    """ワークフローが受け付けられない・想定しない形の応答は ComfyUIError。"""
    with pytest.raises(ComfyUIError):
        await _client(lambda _: response).queue_prompt(WORKFLOW)


@pytest.mark.anyio
async def test_get_history_not_finished() -> None:
    """まだ終わっていなければ（空のオブジェクト）None。"""
    requests: list[httpx2.Request] = []

    result = await _recording_client(requests, httpx2.Response(200, json={})).get_history("p1")

    assert result is None
    assert requests[0].method == "GET"
    assert str(requests[0].url) == "http://comfyui:8188/history/p1"


@pytest.mark.anyio
async def test_get_history_success() -> None:
    """終わっていれば、成功したかと、ノードごとの出力の画像を返す。"""
    body = {
        "p1": {
            "prompt": [],
            "outputs": {
                "7": {
                    "images": [
                        {"filename": "a_00001_.png", "subfolder": "", "type": "temp"},
                        {"filename": "a_00002_.png", "subfolder": "sub", "type": "temp"},
                    ]
                },
                "9": {"text": ["画像ではない出力"]},
            },
            "status": {"status_str": "success", "completed": True, "messages": []},
        }
    }

    result = await _client(lambda _: httpx2.Response(200, json=body)).get_history("p1")

    assert result == ComfyUIPromptResult(
        succeeded=True,
        images={
            "7": [
                ComfyUIImage(filename="a_00001_.png", subfolder="", type="temp"),
                ComfyUIImage(filename="a_00002_.png", subfolder="sub", type="temp"),
            ]
        },
    )


@pytest.mark.anyio
async def test_get_history_audio() -> None:
    """PreviewAudio の出力（audio）は、ノードごとの出力の音として返す。

    27_api_sound.md の「2.」。
    """
    body = {
        "p1": {
            "outputs": {
                "8": {
                    "audio": [{"filename": "ComfyUI_00001_.flac", "subfolder": "", "type": "temp"}]
                }
            },
            "status": {"status_str": "success", "completed": True, "messages": []},
        }
    }

    result = await _client(lambda _: httpx2.Response(200, json=body)).get_history("p1")

    assert result == ComfyUIPromptResult(
        succeeded=True,
        images={},
        audio={"8": [ComfyUIImage(filename="ComfyUI_00001_.flac", subfolder="", type="temp")]},
    )


@pytest.mark.parametrize(
    "status",
    [
        {"status_str": "error", "completed": False, "messages": []},
        {"status_str": "success", "completed": False, "messages": []},
    ],
    ids=["error", "not-completed"],
)
@pytest.mark.anyio
async def test_get_history_failed(status: dict[str, object]) -> None:
    """ComfyUI の実行のエラー（status_str が error など）は、成功していない結果。"""
    body = {"p1": {"outputs": {}, "status": status}}

    result = await _client(lambda _: httpx2.Response(200, json=body)).get_history("p1")

    assert result == ComfyUIPromptResult(succeeded=False, images={})


@pytest.mark.parametrize(
    "body",
    [
        ["p1"],
        {"p1": "x"},
        {"p1": {"outputs": {}}},
        {"p1": {"outputs": [], "status": {"status_str": "success", "completed": True}}},
        {"p1": {"outputs": {"7": {"images": "x"}}, "status": {"status_str": "success"}}},
        {"p1": {"outputs": {"7": {"images": [{"filename": 1}]}}, "status": {}}},
        {"p1": {"outputs": {"7": {"images": ["x"]}}, "status": {}}},
        {"p1": {"outputs": {"8": {"audio": "x"}}, "status": {}}},
        {"p1": {"outputs": {"8": {"audio": [{"filename": "a.flac"}]}}, "status": {}}},
    ],
    ids=[
        "not-object",
        "entry-not-object",
        "no-status",
        "outputs-not-object",
        "images-not-list",
        "filename-not-string",
        "image-not-object",
        "audio-not-list",
        "audio-type-missing",
    ],
)
@pytest.mark.anyio
async def test_get_history_unexpected(body: object) -> None:
    """想定しない形の応答は ComfyUIError。"""
    with pytest.raises(ComfyUIError):
        await _client(lambda _: httpx2.Response(200, json=body)).get_history("p1")


@pytest.mark.anyio
async def test_get_image() -> None:
    """GET /view で、ファイル名・サブフォルダ・種類を指定して画像のバイト列を取り出す。"""
    requests: list[httpx2.Request] = []
    client = _recording_client(requests, httpx2.Response(200, content=b"\x89PNGdata"))

    data = await client.get_image(ComfyUIImage(filename="a b.png", subfolder="sub", type="temp"))

    assert data == b"\x89PNGdata"
    assert requests[0].method == "GET"
    assert requests[0].url.path == "/view"
    assert dict(requests[0].url.params) == {
        "filename": "a b.png",
        "subfolder": "sub",
        "type": "temp",
    }


@pytest.mark.anyio
async def test_get_audio() -> None:
    """音も GET /view で取り出す（画像と同じ）。"""
    requests: list[httpx2.Request] = []
    client = _recording_client(requests, httpx2.Response(200, content=b"fLaCdata"))

    data = await client.get_audio(ComfyUIImage(filename="a.flac", subfolder="", type="temp"))

    assert data == b"fLaCdata"
    assert requests[0].url.path == "/view"
    assert dict(requests[0].url.params) == {"filename": "a.flac", "subfolder": "", "type": "temp"}


@pytest.mark.anyio
async def test_cancel() -> None:
    """POST /queue の delete と POST /interrupt の両方を送る。"""
    requests: list[httpx2.Request] = []

    await _recording_client(requests).cancel("p1")

    assert [(r.method, r.url.path, json.loads(r.content)) for r in requests] == [
        ("POST", "/queue", {"delete": ["p1"]}),
        ("POST", "/interrupt", {"prompt_id": "p1"}),
    ]


@pytest.mark.anyio
async def test_cancel_sends_interrupt_after_queue_failure() -> None:
    """待ちから外すのに失敗しても、/interrupt は送ってから例外を投げる。"""
    paths: list[str] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        paths.append(request.url.path)
        if request.url.path == "/queue":
            return httpx2.Response(500)
        return httpx2.Response(200)

    with pytest.raises(ComfyUIError):
        await _client(handler).cancel("p1")

    assert paths == ["/queue", "/interrupt"]


@pytest.mark.anyio
async def test_delete_history() -> None:
    """POST /history の delete で、履歴から消す。"""
    requests: list[httpx2.Request] = []

    await _recording_client(requests).delete_history("p1")

    assert [(r.method, r.url.path, json.loads(r.content)) for r in requests] == [
        ("POST", "/history", {"delete": ["p1"]})
    ]


@CALLS
@pytest.mark.parametrize(
    "error",
    [httpx2.ConnectError, httpx2.ReadTimeout],
    ids=["connect-error", "timeout"],
)
@pytest.mark.anyio
async def test_transport_error(
    call: Callable[[ComfyUIClient], Awaitable[object]], error: type[httpx2.TransportError]
) -> None:
    """接続できない・タイムアウトは ComfyUIUnavailableError。"""

    def handler(request: httpx2.Request) -> httpx2.Response:
        raise error("失敗", request=request)

    with pytest.raises(ComfyUIUnavailableError):
        await call(_client(handler))


@CALLS
@OTHER_HTTP_ERRORS
@pytest.mark.anyio
async def test_other_http_error(
    call: Callable[[ComfyUIClient], Awaitable[object]],
    handler: Callable[[httpx2.Request], httpx2.Response],
) -> None:
    """一覧以外では、接続の失敗でない httpx2 の例外は ComfyUIError（08 の「9.」）。"""
    with pytest.raises(ComfyUIError):
        await call(_client(handler))


@CALLS
@pytest.mark.anyio
async def test_error_status(call: Callable[[ComfyUIClient], Awaitable[object]]) -> None:
    """エラーの応答（500）は ComfyUIError。"""
    with pytest.raises(ComfyUIError):
        await call(_client(lambda _: httpx2.Response(500, text="error")))
