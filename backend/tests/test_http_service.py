"""外部サービスの応答の確かめ（app/services/http_service.py）のテスト。

数の確かめ（04_backend_base.md の「17.」「18.」）。
そのほかの関数は、各クライアントのテストで確かめる。
"""

import math
from typing import Any

import pytest

from app.services.http_service import parse_finite_number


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
