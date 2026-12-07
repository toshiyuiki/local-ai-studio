"""リクエストの型の共通の部品（文字列の確認・省略できる項目の既定値など）。"""

import base64
import binascii
from collections.abc import Callable
from typing import Annotated, Any

from pydantic import EncodedBytes, EncoderProtocol, Field, WithJsonSchema
from pydantic_core import PydanticCustomError

# 小数第 1 位かを確かめるときの誤差（0.3 は 2 進数では 0.1 の 3 倍ちょうどにならないため）
TENTHS_TOLERANCE = 1e-6


def reject_nul(value: str) -> str:
    """NUL 文字を含む文字列を拒む（422）。

    PostgreSQL の文字列には NUL を入れられず、保存するとエラー（500）になるため。
    """
    if "\x00" in value:
        raise ValueError("NUL 文字は使えません")
    return value


def blank_rejector(message: str) -> Callable[[str], str]:
    """空白（改行を含む）だけの文字列を拒む（422）確認を作る。message は拒むときの文。

    AfterValidator に渡して使う（文は API ごとに違うため、引数で受け取る）。
    """

    def reject_blank(value: str) -> str:
        if not value.strip():
            raise ValueError(message)
        return value

    return reject_blank


def reject_path_separators(value: str) -> str:
    """名前に、パスの区切り（/ とバックスラッシュ）を含むものを拒む（422）。

    文書の名前・ライブラリの画像の名前で使う。
    """
    if "/" in value or "\\" in value:
        raise ValueError("/ と \\ は使えません")
    return value


def _drop_default(schema: dict[str, Any]) -> None:
    """OpenAPI のスキーマから既定値（null）を消す。

    変更のリクエストの項目は「省略できるが、null は送れない」ため、型（string など）と
    合わない既定値 null を API ドキュメント・frontend の型に出さないようにする。
    """
    schema.pop("default", None)


def omittable() -> Any:
    """変更のリクエストで、省略できる（null は送れない）項目の既定値。

    既定値の None は検証されないため、省略したときだけ None になる。null を送ると 422。
    送った項目は model_fields_set で判断する。
    """
    return Field(default=None, json_schema_extra=_drop_default)


def tenths_validator(message: str) -> Callable[[float], float]:
    """小数第 1 位までの数にする確認を作る。0.1 の倍数でなければ拒む（422）。

    浮動小数の誤差（TENTHS_TOLERANCE 以内）は丸めて受け付け、整数も受け付ける。
    message は拒むときの文。AfterValidator に渡して使う（効果音の長さ、ボイスの速さ・
    スタイルの強さ・声の高さ）。
    """

    def to_tenths(value: float) -> float:
        tenths = round(value * 10)
        if abs(value * 10 - tenths) > TENTHS_TOLERANCE:
            raise ValueError(message)
        return tenths / 10

    return to_tenths


class StrictBase64Encoder(EncoderProtocol):
    """base64（RFC 4648、改行なし）だけを受け付ける。

    pydantic の Base64Bytes は、base64 の文字以外を読み飛ばして戻すため使わない。
    base64.b64decode(..., validate=True) で戻し、正しくなければ 422 にする
    （08_backend_additions.md の「5.」、25_api_image_search.md の「3.」）。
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
