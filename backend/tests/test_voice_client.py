"""VoiceClient のテスト（28_api_voice.md の「2.」）。

voice の応答は、httpx2 の MockTransport でまねる。
"""

import json
from collections.abc import Callable
from typing import Any

import httpx2
import pytest

from app.services.voice_client import (
    VOICE_SYNTHESIZE_TIMEOUT,
    VOICE_TIMEOUT,
    VoiceClient,
    VoiceEntry,
    VoiceServiceError,
    VoiceSynthesizeError,
    VoiceSynthesizeParams,
    VoiceTimeoutError,
    VoiceUnavailableError,
    create_http_client,
)
from tests.conftest import b64
from tests.http_errors import broken_gzip_response, raise_too_many_redirects

pytestmark = pytest.mark.anyio

FLAC = b"fLaC" + b"voice"
PARAMS = VoiceSynthesizeParams(
    text="こんにちは", voice="jvnv-F1-jp", style="Happy", speed=1.5, style_weight=2.0, pitch=0.9
)


def _client(handler: Callable[[httpx2.Request], httpx2.Response]) -> VoiceClient:
    http = httpx2.AsyncClient(base_url="http://voice:8000", transport=httpx2.MockTransport(handler))
    return VoiceClient(http)


def _respond(status: int, body: Any) -> Callable[[httpx2.Request], httpx2.Response]:
    def handler(request: httpx2.Request) -> httpx2.Response:
        return httpx2.Response(status, json=body)

    return handler


def _raise(error: Exception) -> Callable[[httpx2.Request], httpx2.Response]:
    def handler(request: httpx2.Request) -> httpx2.Response:
        raise error

    return handler


def test_timeouts() -> None:
    """接続は 5 秒、声の一覧は 10 秒、声の生成は 600 秒。"""
    assert VOICE_TIMEOUT.connect == 5.0
    assert VOICE_TIMEOUT.read == 10.0
    assert VOICE_SYNTHESIZE_TIMEOUT.connect == 5.0
    assert VOICE_SYNTHESIZE_TIMEOUT.read == 600.0
    http = create_http_client("http://voice:8000")
    assert http.timeout == VOICE_TIMEOUT


# ---- 声の一覧 ----


async def test_list_voices() -> None:
    body = [{"name": "jvnv-F1-jp", "styles": ["Neutral", "Happy"]}, {"name": "b", "styles": []}]
    requests: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        return httpx2.Response(200, json=body)

    voices = await _client(handler).list_voices()

    assert voices == [
        VoiceEntry(name="jvnv-F1-jp", styles=["Neutral", "Happy"]),
        VoiceEntry(name="b", styles=[]),
    ]
    assert requests[0].method == "GET"
    assert requests[0].url.path == "/voices"


@pytest.mark.parametrize(
    "body",
    [
        {"name": "a"},
        [{"name": "", "styles": []}],
        [{"name": 1, "styles": []}],
        [{"name": "a", "styles": "Neutral"}],
        [{"name": "a", "styles": [1]}],
        [{"name": "a", "styles": [""]}],
        ["a"],
    ],
)
async def test_list_voices_unexpected(body: Any) -> None:
    with pytest.raises(VoiceServiceError):
        await _client(_respond(200, body)).list_voices()


async def test_list_voices_error_response() -> None:
    with pytest.raises(VoiceServiceError):
        await _client(_respond(500, {"detail": "x"})).list_voices()


@pytest.mark.parametrize(
    "error",
    [
        httpx2.ConnectError("x"),
        httpx2.ConnectTimeout("x"),
        httpx2.ReadTimeout("x"),
    ],
)
async def test_list_voices_unavailable(error: Exception) -> None:
    """一覧は、時間切れも接続できないときと同じにする。"""
    with pytest.raises(VoiceUnavailableError):
        await _client(_raise(error)).list_voices()


# ---- 声の生成 ----


async def test_synthesize() -> None:
    requests: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        return httpx2.Response(
            200,
            json={
                "audio": b64(FLAC),
                "sample_rate": 44100,
                "duration_sec": 4.24,
                "elapsed_ms": 6300,
                "style_bert_vits2_version": "2.5.0",
            },
        )

    result = await _client(handler).synthesize(PARAMS)

    assert result.audio == FLAC
    assert result.duration_sec == 4.24
    request = requests[0]
    assert request.method == "POST"
    assert request.url.path == "/synthesize"
    assert json.loads(request.content) == {
        "text": "こんにちは",
        "voice": "jvnv-F1-jp",
        "style": "Happy",
        "speed": 1.5,
        "style_weight": 2.0,
        "pitch": 0.9,
    }
    # 生成だけは読み込みを 600 秒待つ
    assert request.extensions["timeout"]["read"] == 600.0


@pytest.mark.parametrize(
    "code", ["bert_not_found", "voice_not_found", "style_not_found", "synthesis_failed"]
)
async def test_synthesize_error(code: str) -> None:
    handler = _respond(400, {"detail": {"code": code, "message": "理由"}})

    with pytest.raises(VoiceSynthesizeError) as error:
        await _client(handler).synthesize(PARAMS)

    assert (error.value.code, error.value.message) == (code, "理由")


@pytest.mark.parametrize(
    ("status", "body"),
    [
        (400, {"detail": {"code": "unknown", "message": "x"}}),
        (400, {"detail": "x"}),
        (400, {"detail": {"code": 1, "message": "x"}}),
        (422, {"detail": []}),
        (500, {"detail": "x"}),
        (200, {"audio": "%%%", "duration_sec": 1.0}),
        (200, {"audio": "", "duration_sec": 1.0}),
        (200, {"audio": 1, "duration_sec": 1.0}),
        (200, {"audio": b64(FLAC), "duration_sec": "1"}),
        (200, {"audio": b64(FLAC), "duration_sec": True}),
        (200, {"audio": b64(FLAC), "duration_sec": -1}),
        # float に入らないほど大きい整数（04 の「18.」）
        (200, {"audio": b64(FLAC), "duration_sec": 10**400}),
        # audio_seconds（numeric(5,1)）に入らない（04 の「18.」）
        (200, {"audio": b64(FLAC), "duration_sec": 10000}),
        (200, {"audio": b64(FLAC)}),
        (200, []),
    ],
)
async def test_synthesize_unexpected(status: int, body: Any) -> None:
    with pytest.raises(VoiceServiceError):
        await _client(_respond(status, body)).synthesize(PARAMS)


async def test_synthesize_max_duration() -> None:
    """audio_seconds（numeric(5,1)）に入る最大の 9999.9 秒は受け取る（04 の「18.」）。"""
    handler = _respond(200, {"audio": b64(FLAC), "duration_sec": 9999.9})

    result = await _client(handler).synthesize(PARAMS)

    assert result.duration_sec == 9999.9


async def test_synthesize_not_json() -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        return httpx2.Response(200, content=b"not json")

    with pytest.raises(VoiceServiceError):
        await _client(handler).synthesize(PARAMS)


@pytest.mark.parametrize("error", [httpx2.ConnectError("x"), httpx2.ConnectTimeout("x")])
async def test_synthesize_unavailable(error: Exception) -> None:
    with pytest.raises(VoiceUnavailableError):
        await _client(_raise(error)).synthesize(PARAMS)


@pytest.mark.parametrize(
    "handler",
    [broken_gzip_response, raise_too_many_redirects],
    ids=["decoding", "redirects"],
)
async def test_other_http_error(handler: Callable[[httpx2.Request], httpx2.Response]) -> None:
    """接続の失敗でない httpx2 の例外は、想定しない応答（VoiceServiceError。04 の「17.」）。"""
    client = _client(handler)
    with pytest.raises(VoiceServiceError):
        await client.list_voices()
    with pytest.raises(VoiceServiceError):
        await client.synthesize(PARAMS)


async def test_synthesize_read_timeout() -> None:
    """接続したあとに応答がないときは、時間切れ（VoiceTimeoutError）。"""
    with pytest.raises(VoiceTimeoutError):
        await _client(_raise(httpx2.ReadTimeout("x"))).synthesize(PARAMS)
