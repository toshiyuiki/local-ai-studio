"""問い合わせの項目（クエリ文字列）の共通の確認：期間（from・to）と ID の範囲。

利用量（24_api_usage_audit.md の「2.」）と操作ログ（同「3.」）で同じ決まりを使う。
"""

from datetime import datetime, timedelta
from typing import Annotated

from pydantic import Field

from app.db.base import BIGINT_MAX

# 期間の最大の長さ（24_api_usage_audit.md の「2.」）
PERIOD_MAX_LENGTH = timedelta(days=400)

# 問い合わせの ID（DB の ID の範囲の外は 422 にする。DB のエラーを防ぐため）
QueryId = Annotated[int, Field(ge=1, le=BIGINT_MAX)]


def validate_period(start: datetime | None, end: datetime | None) -> None:
    """期間（from・to）を確かめる。どちらかを省略したときは確かめない。

    from が to と同じかあと、または期間が 400 日より長ければ ValueError（422）。
    タイムゾーンのない日時は、型（AwareDatetime）で 422 にする。
    """
    if start is None or end is None:
        return
    if start >= end:
        raise ValueError("from は to より前の日時にしてください")
    if end - start > PERIOD_MAX_LENGTH:
        raise ValueError("期間は 400 日以内にしてください")
