"""利用量の API（/api/admin/usage）。管理者だけが使える。24_api_usage_audit.md の「2.」。

見るだけの操作のため、操作ログは記録しない（同「1.」）。
"""

from typing import Annotated

from fastapi import Query

from app.api.deps import DbSession, admin_router
from app.schemas.usage import AdminUsageQuery, UsageReport
from app.services import usage as usage_service

# ルーターのすべての API で、管理者かを確かめる（一般ユーザーは 403）
router = admin_router("/admin/usage")


@router.get("", response_model=UsageReport)
def get_usage(query: Annotated[AdminUsageQuery, Query()], db: DbSession) -> UsageReport:
    """すべてのユーザー・プロジェクトの利用量（「プロジェクト × ユーザー」ごとと合計）。

    期間は必須。プロジェクト・ユーザーで絞り込める。
    """
    conditions = usage_service.UsageFilter(
        from_=query.from_, to=query.to, project_id=query.project_id, user_id=query.user_id
    )
    return UsageReport.model_validate(usage_service.summarize_usage(db, conditions))
