"""外部サービスの応答の確かめ（app/services/http_service.py）のテスト。

数の確かめ（08_backend_additions.md の「9.」「10.」）。
そのほかの関数は、各クライアントのテストで確かめる。
"""

import math
from typing import Any

import httpx2
import pytest

from app.services.http_service import (
    FLOAT32_MAX,
    INT4_MAX,
    is_non_negative_int,
    is_positive_int,
    map_send_errors,
    parse_finite_number,
    parse_nonzero_vector,
    parse_vector_value,
    round_to_float32,
)


class _ServiceError(Exception):
    """テスト用の、サービスの想定しない応答の例外。"""


@pytest.mark.parametrize(
    ("value", "expected"),
    [(0, 0.0), (1, 1.0), (-2.5, -2.5), (10**300, 1e300), (1e308, 1e308)],
)
def test_parse_finite_number(value: Any, expected: float) -> None:
    """有限の数は float で返す（1e308 以下の大きな整数も受け取る）。"""
    result = parse_finite_number(value, _ServiceError)

    assert isinstance(result, float)
    assert result == expected


@pytest.mark.parametrize(
    "value",
    [None, "1", True, [1], math.nan, math.inf, -math.inf, 10**400, -(10**400)],
    ids=["none", "str", "bool", "list", "nan", "inf", "-inf", "huge", "-huge"],
)
def test_parse_finite_number_invalid(value: Any) -> None:
    """数でない・有限でない・float に入らないほど大きい整数は、渡した例外にする。"""
    with pytest.raises(_ServiceError):
        parse_finite_number(value, _ServiceError)


def test_parse_finite_number_non_negative() -> None:
    """non_negative なら、0 は受け取り、負の数は渡した例外にする。"""
    assert parse_finite_number(0, _ServiceError, non_negative=True) == 0.0
    with pytest.raises(_ServiceError):
        parse_finite_number(-0.1, _ServiceError, non_negative=True)


# ---- DB の列に入らない値（08_backend_additions.md の「10.」） ----


@pytest.mark.parametrize("value", [FLOAT32_MAX, -FLOAT32_MAX, 0, -0.5, 1e-50])
def test_parse_vector_value(value: Any) -> None:
    """絶対値が float32 の最大値以下なら受け取る（float32 で 0 になる小さな値も受け取る）。"""
    assert parse_vector_value(value, _ServiceError) == float(value)


@pytest.mark.parametrize(
    "value",
    [3.41e38, -3.41e38, 1e300, 10**39, math.nan, math.inf, 10**400, "0.1", True],
    ids=["over", "-over", "1e300", "int", "nan", "inf", "huge", "str", "bool"],
)
def test_parse_vector_value_invalid(value: Any) -> None:
    """float32 に入らない値・有限の数でない値は、渡した例外にする。"""
    with pytest.raises(_ServiceError):
        parse_vector_value(value, _ServiceError)


@pytest.mark.parametrize(
    ("value", "expected"),
    [(0, True), (INT4_MAX, True), (-1, False), (INT4_MAX + 1, False), (True, False), (1.0, False)],
)
def test_is_non_negative_int(value: Any, expected: bool) -> None:
    """0 以上 2^31 - 1 以下の整数だけ（bool・float は除く）。"""
    assert is_non_negative_int(value) is expected


@pytest.mark.parametrize(
    ("value", "expected"),
    [(1, True), (INT4_MAX, True), (0, False), (INT4_MAX + 1, False), (True, False)],
)
def test_is_positive_int(value: Any, expected: bool) -> None:
    """1 以上 2^31 - 1 以下の整数だけ（bool は除く）。"""
    assert is_positive_int(value) is expected


@pytest.mark.parametrize(
    ("value", "expected"),
    [(0.5, 0.5), (1e-50, 0.0), (1e-46, 0.0), (FLOAT32_MAX, FLOAT32_MAX), (-2.0, -2.0)],
)
def test_round_to_float32(value: float, expected: float) -> None:
    """float32 に丸める（pgvector と同じく、float32 で 0 になる小さな値は 0.0）。"""
    assert round_to_float32(value) == expected


def test_round_to_float32_keeps_subnormal() -> None:
    """float32 の非正規化数（pgvector も 0 にしない）は 0 にしない。"""
    assert round_to_float32(1e-45) != 0.0


def test_parse_nonzero_vector() -> None:
    """値を float の配列にして返す（1 つでも float32 で 0 にならない値があれば受け取る）。"""
    assert parse_nonzero_vector([0, 1e-45, -2], _ServiceError) == [0.0, 1e-45, -2.0]


@pytest.mark.parametrize(
    "values",
    [[0, 0], [0.0, -0.0], [1e-50, 1e-50], [1, math.nan], [1, 3.41e38]],
    ids=["zero", "signed-zero", "float32-zero", "nan", "over"],
)
def test_parse_nonzero_vector_invalid(values: list[Any]) -> None:
    """float32 ですべて 0・正しくない値があれば、渡した例外にする。"""
    with pytest.raises(_ServiceError):
        parse_nonzero_vector(values, _ServiceError)


# ---- 送信の例外の変換（08_backend_additions.md の「10.」の最後） ----


class _UnavailableError(Exception):
    """テスト用の、サービスの接続できない例外。"""


@pytest.mark.parametrize(
    "error",
    [httpx2.ConnectError("x"), httpx2.ReadTimeout("x"), httpx2.RemoteProtocolError("x")],
    ids=["connect", "timeout", "protocol"],
)
def test_map_send_errors_transport(error: Exception) -> None:
    """TransportError（とその子）は unavailable にし、元の例外をつなぐ。"""
    with pytest.raises(_UnavailableError) as raised:
        with map_send_errors(_UnavailableError, _ServiceError):
            raise error

    assert raised.value.__cause__ is error


@pytest.mark.parametrize(
    "error",
    [httpx2.DecodingError("x"), httpx2.TooManyRedirects("x")],
    ids=["decoding", "redirects"],
)
def test_map_send_errors_other_http_error(error: Exception) -> None:
    """TransportError でない HTTPError は unexpected にし、元の例外をつなぐ。"""
    with pytest.raises(_ServiceError) as raised:
        with map_send_errors(_UnavailableError, _ServiceError):
            raise error

    assert raised.value.__cause__ is error


def test_map_send_errors_passes_other_errors() -> None:
    """httpx2 の例外でないものは、そのまま通す。"""
    with pytest.raises(KeyError):
        with map_send_errors(_UnavailableError, _ServiceError):
            raise KeyError("x")


def test_map_send_errors_no_error() -> None:
    """例外がなければ何もしない。"""
    with map_send_errors(_UnavailableError, _ServiceError):
        value = 1

    assert value == 1
