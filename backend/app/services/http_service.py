"""外部サービスの応答を確かめる共通の処理（04_backend_base.md の「17.」）。

外部サービスのクライアント（app/services/comfyui.py・image_embedder.py・forma_runner.py・
voice_client.py）から使う。投げる例外のクラスは、サービスごとのもの（想定しない応答の例外）を
引数で受け取る。
"""

import base64
import binascii
import math
from typing import Any

import httpx2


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
    """0 以上の整数か（bool は int の一種のため除く）。"""
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def is_positive_int(value: Any) -> bool:
    """1 以上の整数か（bool は除く）。"""
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def parse_finite_number(value: Any, error: type[Exception], *, non_negative: bool = False) -> float:
    """有限の数（bool は除く）を float で返す。

    数でない・有限でない（float に入らないほど大きい整数を含む）・（non_negative なら）負の
    ときは error（04_backend_base.md の「18.」）。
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
