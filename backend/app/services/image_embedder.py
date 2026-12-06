"""image-embedder の呼び出し（25_api_image_search.md の「2.」）。

API には get_image_embedder_client（app/api/deps.py）で渡す。テストでは偽物に差し替える。
特徴を作る作業者（app/services/image_embedding_worker.py）も、このクライアントで呼ぶ。
"""

import base64
import binascii
import math
from dataclasses import dataclass
from typing import Any

import httpx2

from app.models.image_library import (
    CHARACTER_EMBEDDING_DIMENSIONS,
    LIBRARY_IMAGE_MODEL_MAX_LENGTH,
    SIMILAR_EMBEDDING_DIMENSIONS,
)

# 接続は 5 秒、読み込みは 60 秒（1 枚 1 秒ほどだが、作業者と検索が重なると待つことがあるため）
IMAGE_EMBEDDER_TIMEOUT = httpx2.Timeout(60.0, connect=5.0)

# image-embedder が 400 で返す detail
INVALID_IMAGE_CODE = "invalid_image"
TOO_MANY_PIXELS_CODE = "too_many_pixels"


class ImageEmbedderUnavailableError(Exception):
    """image-embedder に接続できない・タイムアウト。"""


class ImageEmbedderInvalidImageError(Exception):
    """画像として読めない・対応していない形式（400 の invalid_image）。"""


class ImageEmbedderTooManyPixelsError(Exception):
    """画素数が多すぎる（400 の too_many_pixels）。"""


class ImageEmbedderError(Exception):
    """image-embedder がほかのエラーの応答を返した・想定しない形の応答（次元の違いを含む）。"""


@dataclass(frozen=True)
class ImageEmbedding:
    """POST /embed の結果。"""

    width: int
    height: int
    # Pillow が判定した形式（JPEG・PNG・WEBP）
    format: str
    # サムネイル（長い辺 256px の WebP のバイト列）
    thumbnail: bytes
    # 同じキャラの検索の特徴（CLIP、512 次元）と、類似画像の検索の特徴（DINOv2、768 次元）
    character: list[float]
    similar: list[float]
    # 特徴を作ったモデル名
    character_model: str
    similar_model: str


def create_http_client(base_url: str) -> httpx2.AsyncClient:
    """image-embedder を呼ぶ HTTP クライアントを作る（起動時に1つ作り、終了時に閉じる）。"""
    return httpx2.AsyncClient(base_url=base_url, timeout=IMAGE_EMBEDDER_TIMEOUT)


class ImageEmbedderClient:
    """image-embedder の API を呼ぶ。"""

    def __init__(self, http: httpx2.AsyncClient) -> None:
        self._http = http

    async def embed(self, image: bytes) -> ImageEmbedding:
        """画像の大きさ・サムネイル・2つの特徴を作る（POST /embed）。

        - 接続できない・タイムアウトは ImageEmbedderUnavailableError
        - 画像として読めないときは ImageEmbedderInvalidImageError、
          画素数が多すぎるときは ImageEmbedderTooManyPixelsError
        - ほかのエラーの応答・想定しない形の応答・次元の違い・ほかの httpx2 の例外
          （応答の圧縮が壊れているなど。04_backend_base.md の「17.」）は ImageEmbedderError
        """
        try:
            response = await self._http.post(
                "/embed", json={"image": base64.b64encode(image).decode("ascii")}
            )
        except httpx2.TransportError as error:
            raise ImageEmbedderUnavailableError from error
        except httpx2.HTTPError as error:
            raise ImageEmbedderError from error
        if response.status_code == httpx2.codes.BAD_REQUEST:
            _raise_bad_request(response)
        try:
            response.raise_for_status()
            data = response.json()
        except (httpx2.HTTPError, ValueError) as error:
            raise ImageEmbedderError from error
        return _parse_embedding(data)


def _raise_bad_request(response: httpx2.Response) -> None:
    """400 の応答の detail から、例外を選んで投げる。"""
    try:
        detail = response.json().get("detail")
    except (ValueError, AttributeError):
        detail = None
    if detail == INVALID_IMAGE_CODE:
        raise ImageEmbedderInvalidImageError
    if detail == TOO_MANY_PIXELS_CODE:
        raise ImageEmbedderTooManyPixelsError
    raise ImageEmbedderError


def _is_positive_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def _parse_vector(value: Any, dimensions: int) -> list[float]:
    """特徴の配列を読む。数の配列で、長さが dimensions でなければ ImageEmbedderError。

    すべて 0 の特徴も ImageEmbedderError にする（コサイン距離が NaN になり、並べられないため）。
    """
    if not isinstance(value, list) or len(value) != dimensions:
        raise ImageEmbedderError
    vector: list[float] = []
    for item in value:
        if isinstance(item, bool) or not isinstance(item, int | float):
            raise ImageEmbedderError
        number = float(item)
        if not math.isfinite(number):
            raise ImageEmbedderError
        vector.append(number)
    if not any(vector):
        raise ImageEmbedderError
    return vector


def _parse_model_name(value: Any) -> str:
    if not isinstance(value, str) or not value or len(value) > LIBRARY_IMAGE_MODEL_MAX_LENGTH:
        raise ImageEmbedderError
    return value


def _parse_embedding(data: Any) -> ImageEmbedding:
    """POST /embed の応答（25_api_image_search.md の「2.」）を読む。"""
    if not isinstance(data, dict):
        raise ImageEmbedderError
    width, height = data.get("width"), data.get("height")
    image_format, thumbnail = data.get("format"), data.get("thumbnail")
    models = data.get("models")
    if (
        not _is_positive_int(width)
        or not _is_positive_int(height)
        or not isinstance(image_format, str)
        or not isinstance(thumbnail, str)
        or not isinstance(models, dict)
    ):
        raise ImageEmbedderError
    try:
        thumbnail_bytes = base64.b64decode(thumbnail, validate=True)
    except (binascii.Error, ValueError) as error:
        raise ImageEmbedderError from error
    if not thumbnail_bytes:
        raise ImageEmbedderError
    return ImageEmbedding(
        width=width,
        height=height,
        format=image_format,
        thumbnail=thumbnail_bytes,
        character=_parse_vector(data.get("character"), CHARACTER_EMBEDDING_DIMENSIONS),
        similar=_parse_vector(data.get("similar"), SIMILAR_EMBEDDING_DIMENSIONS),
        character_model=_parse_model_name(models.get("character")),
        similar_model=_parse_model_name(models.get("similar")),
    )
