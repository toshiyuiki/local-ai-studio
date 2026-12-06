"""FormaRunnerClient と、API の 400・503 への変換のテスト。

forma-runner の応答は、httpx2 の MockTransport でまねる（26_api_model3d.md の「2.」「8.」）。
"""

import json
from collections.abc import Callable
from typing import Any

import httpx2
import pytest
from fastapi import HTTPException

from app.api.forma_runner import call_forma_runner_or_503
from app.core.config import get_settings
from app.db.session import SessionLocal
from app.services.forma_runner import (
    FORMA_RUNNER_TIMEOUT,
    FormaRunnerClient,
    FormaRunnerError,
    FormaRunnerUnavailableError,
    FormaScriptError,
    create_http_client,
)
from tests.conftest import b64
from tests.http_errors import broken_gzip_response, raise_too_many_redirects

GLB = b"glTF\x02\x00\x00\x00glb"
PNG = b"\x89PNG\r\n\x1a\npng"
STL = b"\x00" * 84


def _client(handler: Callable[[httpx2.Request], httpx2.Response]) -> FormaRunnerClient:
    http = httpx2.AsyncClient(
        base_url="http://forma-runner:8000", transport=httpx2.MockTransport(handler)
    )
    return FormaRunnerClient(http)


def _stats(**overrides: Any) -> dict[str, Any]:
    stats: dict[str, Any] = {
        "size": [0.116, 0.08, 0.1],
        "vertex_count": 410,
        "face_count": 820,
        "components": 1,
        "watertight": True,
    }
    stats.update(overrides)
    return stats


def _eval_body(**overrides: Any) -> dict[str, Any]:
    """POST /eval の正しい応答（overrides で項目を差し替える）。"""
    body: dict[str, Any] = {
        "glb": b64(GLB),
        "preview_png": b64(PNG),
        "stats": _stats(),
        "warnings": ["part 'mug' has 1 micro-sliver faces"],
        "elapsed_ms": 16,
        "forma_version": "0.4.2",
    }
    body.update(overrides)
    return body


def test_create_http_client() -> None:
    """接続先とタイムアウト（接続 5 秒・読み込み 60 秒）。"""
    http = create_http_client("http://forma-runner:8000")
    assert str(http.base_url) == "http://forma-runner:8000"
    assert http.timeout == FORMA_RUNNER_TIMEOUT
    assert (FORMA_RUNNER_TIMEOUT.connect, FORMA_RUNNER_TIMEOUT.read) == (5.0, 60.0)


# ---- evaluate ----


@pytest.mark.anyio
async def test_evaluate() -> None:
    """台本を POST /eval に送り、GLB・プレビュー・数値を返す。"""
    requests: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        return httpx2.Response(200, json=_eval_body())

    result = await _client(handler).evaluate("a = box(1, 1, 1)")

    assert requests[0].method == "POST"
    assert str(requests[0].url) == "http://forma-runner:8000/eval"
    assert json.loads(requests[0].content) == {"script": "a = box(1, 1, 1)"}
    assert (result.glb, result.preview_png) == (GLB, PNG)
    assert result.size == (0.116, 0.08, 0.1)
    assert (result.vertex_count, result.face_count, result.components) == (410, 820, 1)
    assert result.watertight is True
    assert result.warnings == ["part 'mug' has 1 micro-sliver faces"]
    assert (result.elapsed_ms, result.forma_version) == (16, "0.4.2")


@pytest.mark.anyio
async def test_evaluate_keeps_at_most_10_warnings() -> None:
    warnings = [f"w{i}" for i in range(12)]
    client = _client(lambda _: httpx2.Response(200, json=_eval_body(warnings=warnings)))
    assert (await client.evaluate("a")).warnings == warnings[:10]


@pytest.mark.anyio
@pytest.mark.parametrize(
    "error",
    [httpx2.ConnectError("接続できない"), httpx2.ReadTimeout("タイムアウト")],
    ids=["connect", "timeout"],
)
async def test_unavailable(error: Exception) -> None:
    """接続できない・タイムアウトは FormaRunnerUnavailableError（3 つの API で同じ）。"""

    def handler(request: httpx2.Request) -> httpx2.Response:
        raise error

    client = _client(handler)
    with pytest.raises(FormaRunnerUnavailableError):
        await client.evaluate("a")
    with pytest.raises(FormaRunnerUnavailableError):
        await client.convert_to_stl(GLB)
    with pytest.raises(FormaRunnerUnavailableError):
        await client.guide()


@pytest.mark.anyio
@pytest.mark.parametrize(
    "handler",
    [broken_gzip_response, raise_too_many_redirects],
    ids=["decoding", "redirects"],
)
async def test_other_http_error(handler: Callable[[httpx2.Request], httpx2.Response]) -> None:
    """接続の失敗でない httpx2 の例外は、想定しない応答（FormaRunnerError。04 の「17.」）。"""
    client = _client(handler)
    with pytest.raises(FormaRunnerError):
        await client.evaluate("a")
    with pytest.raises(FormaRunnerError):
        await client.convert_to_stl(GLB)
    with pytest.raises(FormaRunnerError):
        await client.guide()


@pytest.mark.anyio
@pytest.mark.parametrize(
    "code", ["load_not_allowed", "timeout", "script_error", "crashed", "too_large"]
)
async def test_evaluate_script_error(code: str) -> None:
    """400 の detail の code・message を FormaScriptError にする。"""
    client = _client(
        lambda _: httpx2.Response(400, json={"detail": {"code": code, "message": "line 1: x"}})
    )

    with pytest.raises(FormaScriptError) as raised:
        await client.evaluate("a")

    assert (raised.value.code, raised.value.message) == (code, "line 1: x")


@pytest.mark.anyio
@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(400, json={"detail": {"code": "invalid_glb", "message": "x"}}),
        httpx2.Response(400, json={"detail": "script_error"}),
        httpx2.Response(400, json={"detail": {"code": "script_error"}}),
        httpx2.Response(400, text="not json"),
        httpx2.Response(422, json={"detail": []}),
        httpx2.Response(500, text="Internal Server Error"),
        httpx2.Response(200, text="not json"),
        httpx2.Response(200, json=[]),
        httpx2.Response(200, json=_eval_body(glb="!!")),
        httpx2.Response(200, json=_eval_body(glb="")),
        httpx2.Response(200, json=_eval_body(preview_png=None)),
        httpx2.Response(200, json=_eval_body(stats=None)),
        httpx2.Response(200, json=_eval_body(stats=_stats(size=[1, 2]))),
        httpx2.Response(200, json=_eval_body(stats=_stats(size=[1, 2, "3"]))),
        httpx2.Response(200, json=_eval_body(stats=_stats(size=[1, 2, -1]))),
        # float に入らないほど大きい整数（04 の「18.」）
        httpx2.Response(200, json=_eval_body(stats=_stats(size=[1, 2, 10**400]))),
        # integer の列に入らない値（04 の「18.」）
        httpx2.Response(200, json=_eval_body(stats=_stats(vertex_count=2**31))),
        httpx2.Response(200, json=_eval_body(stats=_stats(face_count=2**31))),
        httpx2.Response(200, json=_eval_body(stats=_stats(components=2**31))),
        httpx2.Response(200, json=_eval_body(elapsed_ms=2**31)),
        httpx2.Response(200, json=_eval_body(stats=_stats(vertex_count=-1))),
        httpx2.Response(200, json=_eval_body(stats=_stats(face_count=1.5))),
        httpx2.Response(200, json=_eval_body(stats=_stats(components=True))),
        httpx2.Response(200, json=_eval_body(stats=_stats(watertight=1))),
        httpx2.Response(200, json=_eval_body(warnings="w")),
        httpx2.Response(200, json=_eval_body(warnings=[1])),
        httpx2.Response(200, json=_eval_body(elapsed_ms=None)),
        httpx2.Response(200, json=_eval_body(forma_version="")),
        httpx2.Response(200, json=_eval_body(forma_version="x" * 17)),
    ],
)
async def test_evaluate_unexpected_response(response: httpx2.Response) -> None:
    """ほかのエラーの応答・想定しない形の応答は FormaRunnerError。"""
    with pytest.raises(FormaRunnerError):
        await _client(lambda _: response).evaluate("a")


# ---- convert_to_stl・guide ----


@pytest.mark.anyio
async def test_convert_to_stl() -> None:
    """GLB を base64 にして POST /convert に送り、STL のバイト列を返す。"""
    requests: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        return httpx2.Response(200, json={"data": b64(STL)})

    assert await _client(handler).convert_to_stl(GLB) == STL
    assert str(requests[0].url) == "http://forma-runner:8000/convert"
    assert json.loads(requests[0].content) == {"glb": b64(GLB), "format": "stl"}


@pytest.mark.anyio
@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(400, json={"detail": {"code": "invalid_glb", "message": "x"}}),
        httpx2.Response(500, text="error"),
        httpx2.Response(200, json=[]),
        httpx2.Response(200, json={"data": "!!"}),
        httpx2.Response(200, json={"data": ""}),
    ],
)
async def test_convert_unexpected_response(response: httpx2.Response) -> None:
    """GLB が読めない（invalid_glb）・想定しない応答は FormaRunnerError。"""
    with pytest.raises(FormaRunnerError):
        await _client(lambda _: response).convert_to_stl(GLB)


@pytest.mark.anyio
async def test_guide() -> None:
    requests: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        return httpx2.Response(200, text="Forma-Pipe\n注意")

    assert await _client(handler).guide() == "Forma-Pipe\n注意"
    assert (requests[0].method, str(requests[0].url)) == ("GET", "http://forma-runner:8000/guide")


@pytest.mark.anyio
@pytest.mark.parametrize(
    "response", [httpx2.Response(500, text="error"), httpx2.Response(200, text="  \n")]
)
async def test_guide_unexpected_response(response: httpx2.Response) -> None:
    with pytest.raises(FormaRunnerError):
        await _client(lambda _: response).guide()


# ---- call_forma_runner_or_503 ----


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("error", "status_code", "detail"),
    [
        (FormaRunnerUnavailableError(), 503, "3D モデルを作るサービスに接続できません"),
        (FormaRunnerError(), 503, "3D モデルを作るサービスに接続できません"),
        (
            FormaScriptError("script_error", "line 1: oops"),
            400,
            "台本にエラーがあります：line 1: oops",
        ),
        (
            FormaScriptError("timeout", "x"),
            400,
            "計算が 10 秒以内に終わりませんでした。"
            "くり抜き（cut）の数を減らすなど、台本を軽くしてください",
        ),
    ],
)
async def test_call_forma_runner_or_503(error: Exception, status_code: int, detail: str) -> None:
    """forma-runner のエラーを、API のエラー（503・400）にする。"""

    async def call() -> None:
        raise error

    with SessionLocal() as db, pytest.raises(HTTPException) as raised:
        await call_forma_runner_or_503(call, db)

    assert raised.value.status_code == status_code
    assert raised.value.detail == detail


@pytest.mark.anyio
async def test_call_forma_runner_or_503_uses_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    """時間・大きさの数字は設定値から作る。"""
    settings = get_settings()
    monkeypatch.setattr(settings, "forma_time_limit_sec", 2.5)
    monkeypatch.setattr(settings, "forma_max_output_mb", 20.0)

    async def call(code: str) -> None:
        raise FormaScriptError(code, "x")

    details = []
    for code in ("timeout", "too_large"):
        with SessionLocal() as db, pytest.raises(HTTPException) as raised:
            await call_forma_runner_or_503(lambda code=code: call(code), db)
        details.append(raised.value.detail)

    assert details[0].startswith("計算が 2.5 秒以内に")
    assert details[1].startswith("できた 3D モデルが大きすぎます（20MB まで）")


@pytest.mark.anyio
async def test_call_forma_runner_or_503_ends_transaction() -> None:
    """呼ぶ前に DB のトランザクションを終え、結果をそのまま返す。"""
    in_transaction: list[bool] = []

    with SessionLocal() as db:
        db.connection()  # トランザクションを始める

        async def call() -> str:
            in_transaction.append(db.in_transaction())
            return "ok"

        assert await call_forma_runner_or_503(call, db) == "ok"

    assert in_transaction == [False]
