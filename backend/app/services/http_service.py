"""外部サービスの送信の例外の変換と、応答の確かめの共通の処理（08 の「9.」「10.」）。

外部サービスのクライアント（app/services/ollama.py・comfyui.py・image_embedder.py・
forma_runner.py・voice_client.py）から使う。投げる例外のクラスは、サービスごとのもの
（想定しない応答の例外。Ollama の埋め込みでは OllamaEmbedError。map_send_errors では
接続できない例外も）を引数で受け取る。
"""

import base64
import binascii
import math
import struct
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import httpx2

# 整数として受け取る最大の値（使う所の値は、すべて DB の integer の列に入れるため。
# 08_backend_additions.md の「10.」）
INT4_MAX = 2**31 - 1

# 埋め込みの値の絶対値の最大（pgvector の vector は float32 で持つため）
FLOAT32_MAX = 3.4028234663852886e38


@contextmanager
def map_send_errors(unavailable: type[Exception], unexpected: type[Exception]) -> Iterator[None]:
    """with 文の中で起きた httpx2 の送信の例外を、サービスの例外に変える（08 の「9.」「10.」）。

    - TransportError（接続の失敗・タイムアウト・通信の途切れ）：unavailable（接続できない）
    - それ以外の HTTPError（応答の圧縮が壊れているなど）：unexpected（想定しない応答）
    - ほかの例外：そのまま通す

    サービスごとの区別がある所（Ollama・ComfyUI の一覧、voice）では使わず、各クライアントで分ける。
    with 文の形にするのは、応答を少しずつ読むストリーミングでも使えるようにするため。
    """
    try:
        yield
    except httpx2.TransportError as error:
        raise unavailable from error
    except httpx2.HTTPError as error:
        raise unexpected from error


def raise_for_status(response: httpx2.Response, error: type[Exception]) -> None:
    """エラーの応答（200 番台以外）なら error。"""
    try:
        response.raise_for_status()
    except httpx2.HTTPError as cause:
        raise error from cause


def parse_json(response: httpx2.Response, error: type[Exception]) -> Any:
    """応答の JSON を読む。JSON でなければ error。"""
    try:
        return response.json()
    except ValueError as cause:
        raise error from cause


def read_json(response: httpx2.Response, error: type[Exception]) -> Any:
    """成功の応答の JSON を読む。エラーの応答・JSON でないときは error。"""
    raise_for_status(response, error)
    return parse_json(response, error)


def read_code_message_detail(response: httpx2.Response, error: type[Exception]) -> tuple[str, str]:
    """400 の応答の detail（{"code", "message"}）を読む。形が違えば error。"""
    try:
        detail = response.json().get("detail")
    except (ValueError, AttributeError) as cause:
        raise error from cause
    if not isinstance(detail, dict):
        raise error
    code, message = detail.get("code"), detail.get("message")
    if not isinstance(code, str) or not isinstance(message, str):
        raise error
    return code, message


def decode_base64(value: Any, error: type[Exception]) -> bytes:
    """base64 の文字列を戻す。文字列でない・正しくない・空なら error。"""
    if not isinstance(value, str):
        raise error
    try:
        data = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError) as cause:
        raise error from cause
    if not data:
        raise error
    return data


def is_non_negative_int(value: Any) -> bool:
    """0 以上 INT4_MAX 以下の整数か（bool は int の一種のため除く）。"""
    return isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= INT4_MAX


def is_positive_int(value: Any) -> bool:
    """1 以上 INT4_MAX 以下の整数か（bool は除く）。"""
    return isinstance(value, int) and not isinstance(value, bool) and 0 < value <= INT4_MAX


def parse_finite_number(value: Any, error: type[Exception], *, non_negative: bool = False) -> float:
    """有限の数（bool は除く）を float で返す。

    数でない・有限でない（float に入らないほど大きい整数を含む）・（non_negative なら）負の
    ときは error（08_backend_additions.md の「10.」）。
    """
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise error
    try:
        number = float(value)
    except OverflowError as cause:
        # JSON の整数は桁数に上限がないため、float に入らないことがある
        raise error from cause
    if not math.isfinite(number) or (non_negative and number < 0):
        raise error
    return number


def parse_vector_value(value: Any, error: type[Exception]) -> float:
    """埋め込みの値（pgvector の vector に入れる数）を float で返す。

    parse_finite_number の確かめに加えて、絶対値が float32 の最大値を超えるときも error
    （pgvector が「out of range」のエラーにするため。08_backend_additions.md の「10.」）。
    """
    number = parse_finite_number(value, error)
    if abs(number) > FLOAT32_MAX:
        raise error
    return number


def round_to_float32(number: float) -> float:
    """float32 に丸めた値を返す（pgvector の vector に入れたときの値。number は FLOAT32_MAX 以下）。

    float32 で 0 になるほど小さい値（例：1e-50）は 0.0 になる。
    """
    return struct.unpack("f", struct.pack("f", number))[0]


def parse_nonzero_vector(values: list[Any], error: type[Exception]) -> list[float]:
    """埋め込みの配列の値を、1 つずつ parse_vector_value で確かめて返す。

    float32（pgvector）に丸めるとすべて 0 になるときも error（コサイン距離が NaN になり、
    検索で並べられないため。08_backend_additions.md の「10.」）。配列の長さは呼び出し側で確かめる。
    """
    vector = [parse_vector_value(value, error) for value in values]
    if not any(round_to_float32(value) for value in vector):
        raise error
    return vector
