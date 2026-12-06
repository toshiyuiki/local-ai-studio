"""ImageEmbedderClient・画像の形式の確認・API の 503 への変換のテスト。

image-embedder の応答は、httpx2 の MockTransport でまねる
（25_api_image_search.md の「2.」「10.」）。
"""

import json
from collections.abc import Callable
from typing import Any

import httpx2
import pytest
from fastapi import HTTPException

from app.api.image_embedder import call_image_embedder_or_503
from app.db.session import SessionLocal
from app.services.image_embedder import (
    IMAGE_EMBEDDER_TIMEOUT,
    ImageEmbedderClient,
    ImageEmbedderError,
    ImageEmbedderInvalidImageError,
    ImageEmbedderTooManyPixelsError,
    ImageEmbedderUnavailableError,
    create_http_client,
)
from app.services.image_files import (
    IMAGE_MAX_BYTES,
    ImageTooLargeError,
    UnsupportedImageTypeError,
    check_image_data,
    detect_content_type,
    is_supported_image_name,
)
from tests.conftest import TEST_JPEG, TEST_PNG, TEST_WEBP, b64
from tests.fake_image_embedder import (
    CHARACTER_DIMENSIONS,
    FAKE_CHARACTER_MODEL,
    FAKE_SIMILAR_MODEL,
    SIMILAR_DIMENSIONS,
)
from tests.http_errors import broken_gzip_response, raise_too_many_redirects
from tests.vectors import unit_vector

THUMBNAIL = b"RIFF\x00\x00\x00\x00WEBPthumb"


def _client(handler: Callable[[httpx2.Request], httpx2.Response]) -> ImageEmbedderClient:
    http = httpx2.AsyncClient(
        base_url="http://image-embedder:8000", transport=httpx2.MockTransport(handler)
    )
    return ImageEmbedderClient(http)


def _embed_body(**overrides: Any) -> dict[str, Any]:
    """POST /embed の正しい応答（overrides で項目を差し替える）。"""
    body: dict[str, Any] = {
        "width": 1200,
        "height": 1600,
        "format": "PNG",
        "thumbnail": b64(THUMBNAIL),
        "character": unit_vector(1, CHARACTER_DIMENSIONS),
        "similar": unit_vector(2, SIMILAR_DIMENSIONS),
        "models": {"character": FAKE_CHARACTER_MODEL, "similar": FAKE_SIMILAR_MODEL},
    }
    body.update(overrides)
    return body


# ---- ImageEmbedderClient ----


@pytest.mark.anyio
async def test_embed() -> None:
    """画像を base64 にして POST /embed に送り、大きさ・サムネイル・特徴・モデル名を返す。"""
    requests: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        return httpx2.Response(200, json=_embed_body())

    result = await _client(handler).embed(TEST_PNG)

    assert requests[0].method == "POST"
    assert str(requests[0].url) == "http://image-embedder:8000/embed"
    assert json.loads(requests[0].content) == {"image": b64(TEST_PNG)}
    assert (result.width, result.height, result.format) == (1200, 1600, "PNG")
    assert result.thumbnail == THUMBNAIL
    assert result.character == unit_vector(1, CHARACTER_DIMENSIONS)
    assert result.similar == unit_vector(2, SIMILAR_DIMENSIONS)
    assert result.character_model == FAKE_CHARACTER_MODEL
    assert result.similar_model == FAKE_SIMILAR_MODEL


@pytest.mark.anyio
@pytest.mark.parametrize(
    "error",
    [httpx2.ConnectError("接続できない"), httpx2.ReadTimeout("タイムアウト")],
    ids=["connect", "timeout"],
)
async def test_embed_unavailable(error: Exception) -> None:
    """接続できない・タイムアウトは ImageEmbedderUnavailableError。"""

    def handler(request: httpx2.Request) -> httpx2.Response:
        raise error

    with pytest.raises(ImageEmbedderUnavailableError):
        await _client(handler).embed(TEST_PNG)


@pytest.mark.anyio
@pytest.mark.parametrize(
    "handler",
    [broken_gzip_response, raise_too_many_redirects],
    ids=["decoding", "redirects"],
)
async def test_embed_other_http_error(
    handler: Callable[[httpx2.Request], httpx2.Response],
) -> None:
    """接続の失敗でない httpx2 の例外は、想定しない応答（ImageEmbedderError。04 の「17.」）。"""
    with pytest.raises(ImageEmbedderError):
        await _client(handler).embed(TEST_PNG)


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("detail", "error"),
    [
        ("invalid_image", ImageEmbedderInvalidImageError),
        ("too_many_pixels", ImageEmbedderTooManyPixelsError),
        ("other", ImageEmbedderError),
    ],
)
async def test_embed_bad_request(detail: str, error: type[Exception]) -> None:
    """400 の detail で例外を分ける（知らない detail は ImageEmbedderError）。"""
    client = _client(lambda _: httpx2.Response(400, json={"detail": detail}))

    with pytest.raises(error):
        await client.embed(TEST_PNG)


@pytest.mark.anyio
@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(400, text="not json"),
        httpx2.Response(422, json={"detail": []}),
        httpx2.Response(500, text="Internal Server Error"),
        httpx2.Response(200, text="not json"),
        httpx2.Response(200, json=[]),
        httpx2.Response(200, json=_embed_body(width=0)),
        httpx2.Response(200, json=_embed_body(height="1600")),
        httpx2.Response(200, json=_embed_body(width=True)),
        httpx2.Response(200, json=_embed_body(format=None)),
        httpx2.Response(200, json=_embed_body(thumbnail="!!")),
        httpx2.Response(200, json=_embed_body(thumbnail="")),
        httpx2.Response(200, json=_embed_body(character=unit_vector(0, CHARACTER_DIMENSIONS - 1))),
        httpx2.Response(200, json=_embed_body(similar=unit_vector(0, SIMILAR_DIMENSIONS - 1))),
        httpx2.Response(200, json=_embed_body(character=["a"] * CHARACTER_DIMENSIONS)),
        httpx2.Response(200, json=_embed_body(character=[0.0] * CHARACTER_DIMENSIONS)),
        httpx2.Response(200, json=_embed_body(similar=[0] * SIMILAR_DIMENSIONS)),
        # float に入らないほど大きい整数（04 の「18.」）
        httpx2.Response(200, json=_embed_body(character=[10**400] * CHARACTER_DIMENSIONS)),
        # DB の列に入らない値（float32 の vector・integer。04 の「18.」）
        httpx2.Response(200, json=_embed_body(similar=[1e300] * SIMILAR_DIMENSIONS)),
        # float32（DB）ではすべて 0 になる特徴
        httpx2.Response(200, json=_embed_body(character=[1e-50] * CHARACTER_DIMENSIONS)),
        httpx2.Response(200, json=_embed_body(width=2**31)),
        httpx2.Response(200, json=_embed_body(height=2**31)),
        httpx2.Response(200, json=_embed_body(models={"character": "clip"})),
        httpx2.Response(200, json=_embed_body(models={"character": "c", "similar": "s" * 201})),
    ],
)
async def test_embed_unexpected_response(response: httpx2.Response) -> None:
    """エラーの応答・想定しない形の応答・次元の違いは ImageEmbedderError。"""
    with pytest.raises(ImageEmbedderError):
        await _client(lambda _: response).embed(TEST_PNG)


def test_create_http_client() -> None:
    """接続先と、タイムアウト（接続 5 秒、読み込み 60 秒）を設定する。"""
    http = create_http_client("http://image-embedder:8000")

    assert str(http.base_url) == "http://image-embedder:8000"
    assert http.timeout == IMAGE_EMBEDDER_TIMEOUT
    assert (http.timeout.connect, http.timeout.read) == (5.0, 60.0)


# ---- 画像の形式の確認（app/services/image_files.py） ----


@pytest.mark.parametrize(
    ("data", "content_type"),
    [
        (TEST_JPEG, "image/jpeg"),
        (TEST_PNG, "image/png"),
        (TEST_WEBP, "image/webp"),
        (b"GIF89a....", None),
        (b"RIFF\x00\x00\x00\x00WAVE", None),
        (b"RIFF", None),
        (b"\xff\xd8", None),
        (b"", None),
    ],
)
def test_detect_content_type(data: bytes, content_type: str | None) -> None:
    """バイト列の先頭で、JPEG・PNG・WebP を見分ける。"""
    assert detect_content_type(data) == content_type


def test_check_image_data() -> None:
    """大きさ（1〜10MB）と形式を確かめ、content_type を返す。"""
    assert check_image_data(TEST_PNG) == "image/png"
    assert check_image_data(TEST_JPEG + b"\x00" * (IMAGE_MAX_BYTES - len(TEST_JPEG))) == (
        "image/jpeg"
    )
    with pytest.raises(ImageTooLargeError):
        check_image_data(b"")
    with pytest.raises(ImageTooLargeError):
        check_image_data(TEST_PNG + b"\x00" * (IMAGE_MAX_BYTES - len(TEST_PNG) + 1))
    with pytest.raises(UnsupportedImageTypeError):
        check_image_data(b"GIF89a")


@pytest.mark.parametrize(
    ("name", "supported"),
    [
        ("a.jpg", True),
        ("a.JPEG", True),
        ("a.Png", True),
        ("a.webp", True),
        ("a.gif", False),
        ("a.avif", False),
        ("png", False),
        ("a.png.txt", False),
    ],
)
def test_is_supported_image_name(name: str, supported: bool) -> None:
    """名前の末尾が .jpg・.jpeg・.png・.webp（大文字・小文字は区別しない）か。"""
    assert is_supported_image_name(name) is supported


# ---- API の 503・400 への変換（app/api/image_embedder.py） ----


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("error", "status_code", "detail"),
    [
        (ImageEmbedderUnavailableError(), 503, "画像の特徴を作るサービスに接続できません"),
        (ImageEmbedderError(), 503, "画像の特徴を作るサービスに接続できません"),
        (ImageEmbedderInvalidImageError(), 400, "画像として読み込めませんでした"),
        (
            ImageEmbedderTooManyPixelsError(),
            400,
            "画像の画素数が多すぎます（4,000 万画素まで）",
        ),
    ],
)
async def test_call_image_embedder_or_503(error: Exception, status_code: int, detail: str) -> None:
    """image-embedder のエラーを、API のエラー（503・400）にする。"""

    async def call() -> None:
        raise error

    with SessionLocal() as db, pytest.raises(HTTPException) as raised:
        await call_image_embedder_or_503(call, db)

    assert raised.value.status_code == status_code
    assert raised.value.detail == detail


@pytest.mark.anyio
async def test_call_image_embedder_or_503_ends_transaction() -> None:
    """呼ぶ前に DB のトランザクションを終え、結果をそのまま返す。"""
    in_transaction: list[bool] = []

    with SessionLocal() as db:
        db.connection()  # トランザクションを始める

        async def call() -> str:
            in_transaction.append(db.in_transaction())
            return "ok"

        assert await call_image_embedder_or_503(call, db) == "ok"

    assert in_transaction == [False]
