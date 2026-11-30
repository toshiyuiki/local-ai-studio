"""API（GET /health・POST /embed）のテスト。モデルは偽物に差し替える。"""

import asyncio
import base64
import io
import threading

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.main import create_app
from app.models import Embeddings
from tests.conftest import FAKE_MODELS, FakeEmbedder, encode_image, to_base64


def test_health(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "models": FAKE_MODELS}


def test_embed_returns_size_format_thumbnail_and_features(
    client: TestClient, embedder: FakeEmbedder
) -> None:
    raw = encode_image(Image.new("RGB", (1200, 1600), (10, 20, 30)), "PNG")

    response = client.post("/embed", json={"image": to_base64(raw)})

    assert response.status_code == 200
    body = response.json()
    assert body["width"] == 1200
    assert body["height"] == 1600
    assert body["format"] == "PNG"
    assert body["models"] == FAKE_MODELS
    assert len(body["character"]) == 512
    assert len(body["similar"]) == 768
    assert body["character"][0] == 1.0
    # サムネイルは長い辺 256px の WebP
    thumbnail = Image.open(io.BytesIO(base64.b64decode(body["thumbnail"])))
    assert thumbnail.format == "WEBP"
    assert thumbnail.size == (192, 256)
    # 特徴を作るものには、RGB にした元の大きさの画像を渡す
    assert len(embedder.images) == 1
    assert embedder.images[0].mode == "RGB"
    assert embedder.images[0].size == (1200, 1600)


@pytest.mark.parametrize(("image_format", "expected"), [("JPEG", "JPEG"), ("WEBP", "WEBP")])
def test_embed_accepts_jpeg_and_webp(client: TestClient, image_format: str, expected: str) -> None:
    raw = encode_image(Image.new("RGB", (64, 32)), image_format)

    response = client.post("/embed", json={"image": to_base64(raw)})

    assert response.status_code == 200
    assert response.json()["format"] == expected
    assert (response.json()["width"], response.json()["height"]) == (64, 32)


@pytest.mark.parametrize(
    "data",
    [
        "これは base64 ではない",
        "",
        to_base64(b"not an image"),
        # 対応していない形式（GIF）
        to_base64(encode_image(Image.new("RGB", (8, 8)), "GIF")),
        # 途中で切れた PNG
        to_base64(encode_image(Image.new("RGB", (64, 64), (1, 2, 3)), "PNG")[:60]),
    ],
)
def test_embed_rejects_invalid_image(client: TestClient, embedder: FakeEmbedder, data: str) -> None:
    response = client.post("/embed", json={"image": data})

    assert response.status_code == 400
    assert response.json() == {"detail": "invalid_image"}
    assert embedder.images == []


def test_embed_rejects_too_many_pixels(client: TestClient, embedder: FakeEmbedder) -> None:
    # 4,000 万画素を超える画像（1 色なので PNG は小さい）
    raw = encode_image(Image.new("L", (8000, 5001)), "PNG")

    response = client.post("/embed", json={"image": to_base64(raw)})

    assert response.status_code == 400
    assert response.json() == {"detail": "too_many_pixels"}
    assert embedder.images == []


def test_embed_requires_image_field(client: TestClient) -> None:
    response = client.post("/embed", json={})
    assert response.status_code == 422


def test_embed_processes_one_at_a_time() -> None:
    """同時に来たリクエストは待たせ、1 件ずつ計算する。"""
    lock = threading.Lock()
    overlaps: list[bool] = []

    class SlowEmbedder(FakeEmbedder):
        def embed(self, image: Image.Image) -> Embeddings:
            # ほかの計算が動いていれば、ロックを取れない
            acquired = lock.acquire(blocking=False)
            overlaps.append(not acquired)
            try:
                threading.Event().wait(0.05)
                return super().embed(image)
            finally:
                if acquired:
                    lock.release()

    app = create_app(SlowEmbedder)
    raw = to_base64(encode_image(Image.new("RGB", (16, 16)), "PNG"))

    async def send_many() -> list[int]:
        import httpx2

        transport = httpx2.ASGITransport(app=app)
        async with app.router.lifespan_context(app):
            async with httpx2.AsyncClient(transport=transport, base_url="http://test") as http:
                responses = await asyncio.gather(
                    *(http.post("/embed", json={"image": raw}) for _ in range(4))
                )
        return [response.status_code for response in responses]

    assert asyncio.run(send_many()) == [200] * 4
    assert overlaps == [False] * 4


def test_startup_fails_when_models_cannot_be_loaded() -> None:
    def broken() -> FakeEmbedder:
        raise OSError("モデルのファイルがありません")

    with pytest.raises(OSError):
        with TestClient(create_app(broken)):
            pass
