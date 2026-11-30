"""操作ログの API（/api/admin/audit-logs）の問い合わせ・レスポンスの型。

24_api_usage_audit.md の「3.」「6.」。

型の名前は、frontend の型（types.gen.ts）の名前になる。
"""

from datetime import datetime
from typing import Annotated, Any, Self

from pydantic import AfterValidator, AwareDatetime, BaseModel, Field, model_validator

from app.models.audit import AUDIT_ACTION_MAX_LENGTH, AuditAction
from app.schemas.query import QueryId, validate_period
from app.schemas.validators import reject_nul

# 一覧で返す行の数（既定と最大）
AUDIT_LOGS_DEFAULT_LIMIT = 100
AUDIT_LOGS_MAX_LIMIT = 200


class AuditLogQuery(BaseModel):
    """操作ログの一覧の問い合わせの項目（クエリ文字列）。"""

    # 期間の始まり（この日時を含む）。タイムゾーンつき。Python の予約語のため、名前を変えて受け取る
    from_: AwareDatetime | None = Field(default=None, alias="from")
    # 期間の終わり（この日時を含まない）。タイムゾーンつき
    to: AwareDatetime | None = None
    # 操作したユーザー
    user_id: QueryId | None = None
    # 操作の種類（前方一致）
    action: (
        Annotated[str, Field(max_length=AUDIT_ACTION_MAX_LENGTH), AfterValidator(reject_nul)] | None
    ) = None
    # プロジェクト
    project_id: QueryId | None = None
    # この ID より前（小さい ID）の行だけを返す（「さらに読み込む」）
    before_id: QueryId | None = None
    # 返す行の数
    limit: int = Field(default=AUDIT_LOGS_DEFAULT_LIMIT, ge=1, le=AUDIT_LOGS_MAX_LIMIT)

    @model_validator(mode="after")
    def _check_period(self) -> Self:
        validate_period(self.from_, self.to)
        return self


class AuditLog(BaseModel):
    """操作ログの1行（GET /api/admin/audit-logs のレスポンスの要素）。"""

    id: int
    created_at: datetime
    # 操作したユーザー（ログインの失敗で、ログイン ID に当たるユーザーがいないときは null）
    user_id: int | None
    # その時のログイン ID（ログインの失敗では入力された値）
    login_id: str
    # ユーザーの今の表示名（ユーザーがいないときは null）
    display_name: str | None
    action: AuditAction
    project_id: int | None
    # プロジェクトの今の名前（プロジェクトに関わらない操作では null）
    project_name: str | None
    target_type: str | None
    target_id: int | None
    detail: dict[str, Any]
