"""テストの共通設定：モデルを読み込まない偽物の Embedder と TestClient。"""

import base64
import io
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.main import create_app
from app.models import Embeddings

FAKE_MODELS = {"character": "fake/character", "similar": "fake/similar"}


class FakeEmbedder:
    """決まった特徴を返す。渡された画像を記録する。"""

    def __init__(self) -> None:
        self.models = dict(FAKE_MODELS)
        self.images: list[Image.Image] = []

    def embed(self, image: Image.Image) -> Embeddings:
        self.images.append(image)
        return Embeddings(character=[1.0] + [0.0] * 511, similar=[0.0] * 767 + [1.0])


@pytest.fixture
def embedder() -> FakeEmbedder:
    return FakeEmbedder()


@pytest.fixture
def client(embedder: FakeEmbedder) -> Iterator[TestClient]:
    # with で lifespan（偽物の読み込み）を動かす
    with TestClient(create_app(lambda: embedder)) as test_client:
        yield test_client


def encode_image(image: Image.Image, image_format: str, **params: object) -> bytes:
    """画像を指定の形式のバイト列にする。"""
    buffer = io.BytesIO()
    image.save(buffer, image_format, **params)
    return buffer.getvalue()


def to_base64(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")
