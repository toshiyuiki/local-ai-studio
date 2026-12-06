"""外部サービスの応答の確かめ（app/services/http_service.py）のテスト。

数の確かめ（04_backend_base.md の「17.」「18.」）。
そのほかの関数は、各クライアントのテストで確かめる。
"""

import math
from typing import Any

import pytest

from app.services.http_service import (
    FLOAT32_MAX,
    INT4_MAX,
    is_non_negative_int,
    is_positive_int,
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


# ---- DB の列に入らない値（04_backend_base.md の「18.」） ----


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
