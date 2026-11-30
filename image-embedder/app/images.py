"""画像の読み込み（base64・形式・画素数の確認、EXIF の向き、RGB）とサムネイル。

25_api_image_search.md の「2.」。
"""

import base64
import binascii
import io
from dataclasses import dataclass

from PIL import Image, ImageOps

# 読み込みを試す形式（Pillow の形式の名前）。ほかの形式の読み込み処理は通さない
OPEN_FORMATS = ("JPEG", "PNG", "WEBP")
# Pillow の format の名前から、応答の format への置き換え。
# MPO は、複数の画像の情報（MPF）が付いた JPEG（HDR の情報を持つスマートフォンの写真など）で、
# 最初の画像が本体の JPEG のため、JPEG として扱う
RESPONSE_FORMATS = {"JPEG": "JPEG", "MPO": "JPEG", "PNG": "PNG", "WEBP": "WEBP"}
# 受け付けられないときに API の detail に入れる値
# （backend の app/services/image_embedder.py の INVALID_IMAGE_CODE・TOO_MANY_PIXELS_CODE と同じ値）
INVALID_IMAGE = "invalid_image"
TOO_MANY_PIXELS = "too_many_pixels"
# 画素数の上限（大きすぎる画像でメモリを使い切らないため）
MAX_PIXELS = 40_000_000
# サムネイルの長い辺（px）
THUMBNAIL_SIZE = 256
# サムネイルの WebP の画質
THUMBNAIL_QUALITY = 80

# 画素数は自分で確かめるため、Pillow の上限（警告・例外）は使わない
Image.MAX_IMAGE_PIXELS = None


class ImageError(Exception):
    """画像として受け付けられないとき。code は API の detail に入れる値。"""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class LoadedImage:
    # EXIF の向きを反映し、RGB にした画像
    image: Image.Image
    # 元のファイルの形式（JPEG・PNG・WEBP）
    format: str


def decode_base64(data: str) -> bytes:
    """base64 の文字列をバイト列に戻す。正しくなければ invalid_image。"""
    try:
        raw = base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ImageError(INVALID_IMAGE) from exc
    if not raw:
        raise ImageError(INVALID_IMAGE)
    return raw


def load_image(raw: bytes) -> LoadedImage:
    """バイト列を画像として読み込む。

    先に大きさだけを読んで画素数を確かめてから、全体を読み込む。
    EXIF の向きを反映し、RGB にする（透明の部分は白で埋める）。
    """
    try:
        image = Image.open(io.BytesIO(raw), formats=OPEN_FORMATS)
    except (OSError, SyntaxError, ValueError) as exc:
        raise ImageError(INVALID_IMAGE) from exc

    image_format = RESPONSE_FORMATS.get(image.format or "")
    if image_format is None:
        raise ImageError(INVALID_IMAGE)
    width, height = image.size
    if width < 1 or height < 1:
        raise ImageError(INVALID_IMAGE)
    if width * height > MAX_PIXELS:
        raise ImageError(TOO_MANY_PIXELS)

    try:
        image.load()
        image = ImageOps.exif_transpose(image)
        image = to_rgb(image)
    except (OSError, SyntaxError, ValueError) as exc:
        # 途中で切れたファイル・壊れたデータなど
        raise ImageError(INVALID_IMAGE) from exc
    return LoadedImage(image=image, format=image_format)


def to_rgb(image: Image.Image) -> Image.Image:
    """RGB にする。透明の部分（アルファ・透明色）は白で埋める。"""
    if image.mode == "I" or image.mode.startswith("I;16"):
        # 16 ビットのグレー：そのまま RGB にすると 255 を超える値が白に切り詰められるため、
        # 256 で割って 8 ビットにする（16 ビットの透明色は扱わない。まれなため）
        return image.convert("I").point(lambda value: value * (1 / 256)).convert("L").convert("RGB")
    has_alpha = image.mode in ("RGBA", "LA", "PA") or (
        image.mode in ("P", "L", "RGB") and "transparency" in image.info
    )
    if has_alpha:
        rgba = image.convert("RGBA")
        background = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        return Image.alpha_composite(background, rgba).convert("RGB")
    if image.mode != "RGB":
        return image.convert("RGB")
    return image


def make_thumbnail(image: Image.Image) -> bytes:
    """長い辺 256px の WebP のサムネイルを作る（小さい画像は拡大しない）。"""
    width, height = image.size
    scale = THUMBNAIL_SIZE / max(width, height)
    if scale < 1:
        # 縮めた新しい画像を作る（元の大きさの写しは作らない。メモリを抑えるため）
        size = (max(1, round(width * scale)), max(1, round(height * scale)))
        thumbnail = image.resize(size, Image.Resampling.LANCZOS, reducing_gap=3.0)
    else:
        thumbnail = image
    buffer = io.BytesIO()
    thumbnail.save(buffer, "WEBP", quality=THUMBNAIL_QUALITY)
    return buffer.getvalue()
