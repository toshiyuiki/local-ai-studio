"""テストで使う、image-embedder の偽物（25_api_image_search.md の「10.」）。

API のテストでは、app.dependency_overrides で get_image_embedder_client をこの偽物に差し替える。
特徴を作る作業者のテストでは、process_next_image にこの偽物を直接渡す。
特徴は、テストで距離を決められるよう、画像のバイト列ごとに指定できる（指定しなければ決まった値）。
"""

import anyio

from app.models.image_library import CHARACTER_EMBEDDING_DIMENSIONS, SIMILAR_EMBEDDING_DIMENSIONS
from app.services.image_embedder import (
    ImageEmbedderUnavailableError,
    ImageEmbedding,
)

# 特徴の次元（列の次元と同じ。CLIP は 512、DINOv2 は 768）
CHARACTER_DIMENSIONS = CHARACTER_EMBEDDING_DIMENSIONS
SIMILAR_DIMENSIONS = SIMILAR_EMBEDDING_DIMENSIONS

# 偽物が返すモデル名
FAKE_CHARACTER_MODEL = "openai/clip-vit-base-patch32"
FAKE_SIMILAR_MODEL = "facebook/dinov2-base"


def unit_vector(index: int, dimensions: int) -> list[float]:
    """index 番目だけが 1 の、長さ 1 のベクトル（距離をテストで決めるため）。"""
    vector = [0.0] * dimensions
    vector[index] = 1.0
    return vector


def fake_thumbnail(image: bytes) -> bytes:
    """偽物が返すサムネイル（画像ごとに違う値）。"""
    return b"RIFF\x00\x00\x00\x00WEBP" + image[:16]


class FakeImageEmbedderClient:
    """ImageEmbedderClient の偽物。

    返す特徴・大きさ、接続できない状態、エラー（読めない画像・画素数）を選べる。
    呼ばれた画像を記録する。
    """

    def __init__(self) -> None:
        # 画像のバイト列ごとの特徴（なければ unit_vector(0, ...)）
        self.character: dict[bytes, list[float]] = {}
        self.similar: dict[bytes, list[float]] = {}
        # 返す大きさ
        self.width = 1200
        self.height = 1600
        # True にすると、接続できないときと同じく ImageEmbedderUnavailableError を投げる
        self.unavailable = False
        # 指定すると、embed でこの例外を投げる（読めない画像・画素数・想定しない応答など）
        self.error: Exception | None = None
        # 指定すると、embed で返す前にこのイベントを待つ（途中の状態を確かめるため）
        self.wait: anyio.Event | None = None
        # 呼ばれた画像（呼ばれた順）
        self.calls: list[bytes] = []

    async def embed(self, image: bytes) -> ImageEmbedding:
        self.calls.append(image)
        if self.wait is not None:
            await self.wait.wait()
        if self.unavailable:
            raise ImageEmbedderUnavailableError
        if self.error is not None:
            raise self.error
        return ImageEmbedding(
            width=self.width,
            height=self.height,
            format="PNG",
            thumbnail=fake_thumbnail(image),
            character=self.character.get(image, unit_vector(0, CHARACTER_DIMENSIONS)),
            similar=self.similar.get(image, unit_vector(0, SIMILAR_DIMENSIONS)),
            character_model=FAKE_CHARACTER_MODEL,
            similar_model=FAKE_SIMILAR_MODEL,
        )
