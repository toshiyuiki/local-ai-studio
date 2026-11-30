"""リクエストの文字列の共通の確認。"""

import base64
import binascii
from typing import Annotated

from pydantic import EncodedBytes, EncoderProtocol, WithJsonSchema
from pydantic_core import PydanticCustomError


def reject_nul(value: str) -> str:
    """NUL 文字を含む文字列を拒む（422）。

    PostgreSQL の文字列には NUL を入れられず、保存するとエラー（500）になるため。
    """
    if "\x00" in value:
        raise ValueError("NUL 文字は使えません")
    return value


class StrictBase64Encoder(EncoderProtocol):
    """base64（RFC 4648、改行なし）だけを受け付ける。

    pydantic の Base64Bytes は、base64 の文字以外を読み飛ばして戻すため使わない。
    base64.b64decode(..., validate=True) で戻し、正しくなければ 422 にする
    （04_backend_base.md の「13.」、25_api_image_search.md の「3.」）。
    `data:` で始まる形は、`:`・`,` などが base64 の文字でないため 422 になる。
    """

    @classmethod
    def decode(cls, data: bytes) -> bytes:
        try:
            return base64.b64decode(data, validate=True)
        except (binascii.Error, ValueError) as error:
            raise PydanticCustomError("base64_decode", "正しい base64 ではありません") from error

    @classmethod
    def encode(cls, value: bytes) -> bytes:
        return base64.b64encode(value)

    @classmethod
    def get_json_format(cls) -> str:
        return "base64"


# base64 の文字列で受け取り、戻したバイト列にする型（画像の登録・検索で共通に使う）。
# OpenAPI では文字列（format: base64）とする（contentMediaType を付けると、frontend の型が
# ファイル（Blob）になることがあるため）
StrictBase64Bytes = Annotated[
    bytes,
    EncodedBytes(encoder=StrictBase64Encoder),
    WithJsonSchema({"type": "string", "format": "base64"}),
]
