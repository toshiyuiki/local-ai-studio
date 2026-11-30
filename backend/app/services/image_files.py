"""画像のバイト列の大きさと形式の確認（25_api_image_search.md の「3.」「6.」）。

画像の登録と検索で共通に使う。base64 の戻し方は app/schemas/validators.py の
StrictBase64Bytes（正しくなければ 422）。画像として正しく読めるかは、ここでは確かめない
（作業者・検索が image-embedder に送ったときに分かる。backend には Pillow を入れない）。
"""

# 1 枚の画像の最大のバイト数（10MB）
IMAGE_MAX_BYTES = 10 * 1024 * 1024

# 形式の名前（content_type）
CONTENT_TYPE_JPEG = "image/jpeg"
CONTENT_TYPE_PNG = "image/png"
CONTENT_TYPE_WEBP = "image/webp"

# 登録できる画像の名前の拡張子（大文字・小文字は区別しない）
IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".webp")

_JPEG_SIGNATURE = b"\xff\xd8\xff"
_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def detect_content_type(data: bytes) -> str | None:
    """バイト列の先頭から形式を決める。JPEG・PNG・WebP のどれでもなければ None。

    - JPEG：FF D8 FF
    - PNG：89 50 4E 47 0D 0A 1A 0A
    - WebP：RIFF....WEBP（先頭 4 バイトが RIFF、8〜11 バイト目が WEBP）
    """
    if data.startswith(_JPEG_SIGNATURE):
        return CONTENT_TYPE_JPEG
    if data.startswith(_PNG_SIGNATURE):
        return CONTENT_TYPE_PNG
    if len(data) >= 12 and data[0:4] == b"RIFF" and data[8:12] == b"WEBP":
        return CONTENT_TYPE_WEBP
    return None


def check_image_data(data: bytes) -> str:
    """画像のバイト列の大きさと形式を確かめ、content_type を返す。

    - 1〜10,485,760 バイトでなければ ImageTooLargeError（0 バイトも同じ扱い）
    - JPEG・PNG・WebP のどれでもなければ UnsupportedImageTypeError
    """
    if not 1 <= len(data) <= IMAGE_MAX_BYTES:
        raise ImageTooLargeError
    content_type = detect_content_type(data)
    if content_type is None:
        raise UnsupportedImageTypeError
    return content_type


def is_supported_image_name(name: str) -> bool:
    """画像の名前の末尾が、登録できる拡張子（.jpg・.jpeg・.png・.webp）か。"""
    return name.lower().endswith(IMAGE_EXTENSIONS)


class ImageTooLargeError(Exception):
    """画像のバイト数が 1〜10MB の外。"""


class UnsupportedImageTypeError(Exception):
    """画像の名前・中身が JPEG・PNG・WebP でない。"""
