"""操作ログの API（/api/admin/audit-logs）。管理者だけが使える。24_api_usage_audit.md の「3.」。"""

from typing import Annotated

from fastapi import Query

from app.api.deps import DbSession, admin_router
from app.schemas.audit import AuditLog, AuditLogQuery
from app.services import audit as audit_service

# ルーターのすべての API で、管理者かを確かめる（一般ユーザーは 403）
router = admin_router("/admin/audit-logs")


@router.get("", response_model=list[AuditLog])
def list_audit_logs(query: Annotated[AuditLogQuery, Query()], db: DbSession) -> list[AuditLog]:
    """操作ログの一覧（新しい順。id の大きい順）。

    期間・ユーザー・操作の種類（前方一致）・プロジェクトで絞り込み、before_id より前の行を
    limit 行まで返す。display_name・project_name は、今のユーザー・プロジェクトの値。
    """
    conditions = audit_service.AuditLogFilter(
        from_=query.from_,
        to=query.to,
        user_id=query.user_id,
        action=query.action,
        project_id=query.project_id,
        before_id=query.before_id,
    )
    return [
        AuditLog(
            id=row.log.id,
            created_at=row.log.created_at,
            user_id=row.log.user_id,
            login_id=row.log.login_id,
            display_name=row.display_name,
            action=row.log.action,
            project_id=row.log.project_id,
            project_name=row.project_name,
            target_type=row.log.target_type,
            target_id=row.log.target_id,
            detail=row.log.detail,
        )
        for row in audit_service.list_audit_logs(db, conditions, query.limit)
    ]
