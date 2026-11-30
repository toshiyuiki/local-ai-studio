"""ライブラリの画像（サムネイル・元の画像）の返し方。管理者の API と画像検索の API で共通に使う。

25_api_image_search.md の「3.」「6.」。
"""

from typing import Any

from fastapi import HTTPException, Response, status

from app.api.errors import (
    IMAGE_TOO_LARGE_DETAIL,
    LIBRARY_IMAGE_NOT_FOUND_DETAIL,
    UNSUPPORTED_IMAGE_TYPE_DETAIL,
)
from app.services.image_files import (
    CONTENT_TYPE_JPEG,
    CONTENT_TYPE_PNG,
    CONTENT_TYPE_WEBP,
    ImageTooLargeError,
    UnsupportedImageTypeError,
)

# サムネイル・元の画像の応答に付ける Cache-Control（同じ ID の画像は変わらないため）
LIBRARY_IMAGE_CACHE_CONTROL = "private, max-age=3600"

# サムネイルの形式
THUMBNAIL_CONTENT_TYPE = "image/webp"

# 元の画像の形式（登録できる形式。OpenAPI の content に使う）
ORIGINAL_CONTENT_TYPES = (CONTENT_TYPE_JPEG, CONTENT_TYPE_PNG, CONTENT_TYPE_WEBP)


def binary_content(*content_types: str) -> dict[str, Any]:
    """画像のバイト列を返す応答の、OpenAPI の content。"""
    return {
        content_type: {"schema": {"type": "string", "format": "binary"}}
        for content_type in content_types
    }


def library_image_not_found() -> HTTPException:
    """画像がないときの 404（「画像が見つかりません」）。"""
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail=LIBRARY_IMAGE_NOT_FOUND_DETAIL
    )


def image_data_bad_request(error: ImageTooLargeError | UnsupportedImageTypeError) -> HTTPException:
    """画像のバイト列の確認（app/services/image_files.py の check_image_data）の例外を 400 にする。

    画像の登録と検索で共通に使う。大きさが違えば「画像は 10MB までです」、
    形式が違えば「登録できるのは JPEG・PNG・WebP の画像だけです」。
    """
    detail = (
        IMAGE_TOO_LARGE_DETAIL
        if isinstance(error, ImageTooLargeError)
        else UNSUPPORTED_IMAGE_TYPE_DETAIL
    )
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)


def library_image_response(data: bytes, content_type: str) -> Response:
    """画像のバイト列を、ブラウザに持たせる形で返す。"""
    return Response(
        content=data,
        media_type=content_type,
        headers={"Cache-Control": LIBRARY_IMAGE_CACHE_CONTROL},
    )
