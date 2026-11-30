"""操作ログの記録と一覧（24_api_usage_audit.md の「3.」「4.」、34_data_usage_audit.md）。

記録は、各サービスの変更の処理から、操作と同じ DB のセッション（トランザクション）で
record_audit を呼んで行う。コミットは呼び出し側で今までどおり行う（操作が失敗して
ロールバックしたら、記録も残らない。記録を足せなければ、操作も失敗になる）。
detail には、パスワード・メッセージの本文・プロンプト・会話のタイトル・文書の本文を入れない。
"""

from collections.abc import Collection, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Self

from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.models import AuditLog, Project, User
from app.models.audit import AUDIT_LOGIN_ID_MAX_LENGTH, AuditAction, AuditTargetType
from app.models.chat import KIND_CHAT, KIND_RAG


@dataclass(frozen=True)
class AuditActor:
    """操作したユーザー（ID と、その時のログイン ID）。

    リクエストの DB のセッションとは別のセッションで記録するとき（ストリーミングの送信、
    生成の取り消し）は、User の行の代わりにこれを渡す（行が期限切れになったあとに、
    読み直しの問い合わせが起きないようにするため）。
    """

    user_id: int
    login_id: str

    @classmethod
    def of(cls, user: User) -> Self:
        """ユーザーの行から作る。"""
        return cls(user_id=user.id, login_id=user.login_id)


# 操作したユーザー（ユーザーの行か、ID とログイン ID）
Actor = User | AuditActor


def actor_user_id(actor: Actor) -> int:
    """操作したユーザーの ID。"""
    return actor.id if isinstance(actor, User) else actor.user_id


def record_audit(
    db: Session,
    actor: Actor,
    action: AuditAction,
    *,
    project_id: int | None = None,
    target_type: AuditTargetType | None = None,
    target_id: int | None = None,
    detail: Mapping[str, Any] | None = None,
) -> AuditLog:
    """操作ログを1行足す（コミットはしない。呼び出し側が操作と一緒にコミットする）。"""
    return _add_row(
        db,
        user_id=actor_user_id(actor),
        login_id=actor.login_id,
        action=action,
        project_id=project_id,
        target_type=target_type,
        target_id=target_id,
        detail=detail,
    )


def record_login_failure(db: Session, user_id: int | None, login_id: str, reason: str) -> AuditLog:
    """ログインの失敗（auth.login_failed）を1行足す（コミットはしない）。

    user_id はログイン ID に当たるユーザー（いなければ None）。login_id は入力された値で、
    PostgreSQL の文字列には NUL を入れられないため取り除き、列の長さ（32 文字）で切る。
    """
    return _add_row(
        db,
        user_id=user_id,
        login_id=login_id.replace("\x00", "")[:AUDIT_LOGIN_ID_MAX_LENGTH],
        action="auth.login_failed",
        detail={"reason": reason},
    )


def _add_row(
    db: Session,
    *,
    user_id: int | None,
    login_id: str,
    action: AuditAction,
    project_id: int | None = None,
    target_type: AuditTargetType | None = None,
    target_id: int | None = None,
    detail: Mapping[str, Any] | None = None,
) -> AuditLog:
    row = AuditLog(
        created_at=datetime.now(UTC),
        user_id=user_id,
        login_id=login_id,
        action=action,
        project_id=project_id,
        target_type=target_type,
        target_id=target_id,
        detail=dict(detail or {}),
    )
    db.add(row)
    return row


def changed_values(current: object, values: Mapping[str, Any]) -> dict[str, Any]:
    """送られてきた項目（None は送っていない）のうち、今の値（current の属性）と違うものを返す。

    values のキーは current の属性の名前。値を変える前に呼ぶ。
    """
    return {
        name: value
        for name, value in values.items()
        if value is not None and getattr(current, name) != value
    }


def allowance_detail(
    current: Collection[Any], wanted: Collection[Any]
) -> dict[str, list[Any]] | None:
    """許可・割り当ての設定の detail（{"added": [...], "removed": [...]}。それぞれ小さい順）。

    追加・削除がどちらもなければ None（記録しない）。
    """
    added = sorted(set(wanted) - set(current))
    removed = sorted(set(current) - set(wanted))
    if not added and not removed:
        return None
    return {"added": added, "removed": removed}


# 会話の種類（kind）ごとの操作の種類
CONVERSATION_CREATE_ACTIONS: dict[str, AuditAction] = {
    KIND_CHAT: "chat.conversation.create",
    KIND_RAG: "rag.conversation.create",
}
CONVERSATION_UPDATE_ACTIONS: dict[str, AuditAction] = {
    KIND_CHAT: "chat.conversation.update",
    KIND_RAG: "rag.conversation.update",
}
CONVERSATION_DELETE_ACTIONS: dict[str, AuditAction] = {
    KIND_CHAT: "chat.conversation.delete",
    KIND_RAG: "rag.conversation.delete",
}
MESSAGE_SEND_ACTIONS: dict[str, AuditAction] = {
    KIND_CHAT: "chat.message.send",
    KIND_RAG: "rag.message.send",
}


# ---- 一覧 ----


@dataclass(frozen=True)
class AuditLogFilter:
    """操作ログの一覧の絞り込み（None は絞り込まない）。"""

    from_: datetime | None = None
    to: datetime | None = None
    user_id: int | None = None
    # 前方一致
    action: str | None = None
    project_id: int | None = None
    before_id: int | None = None


@dataclass(frozen=True)
class AuditLogRow:
    """操作ログの行と、今のユーザーの表示名・プロジェクトの名前（なければ None）。"""

    log: AuditLog
    display_name: str | None
    project_name: str | None


def _escape_like(value: str) -> str:
    """LIKE の特別な文字（\\・%・_）を、文字そのものとして扱うようにする。"""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _select_audit_logs(
    conditions: AuditLogFilter,
) -> Select[tuple[AuditLog, str | None, str | None]]:
    query = (
        select(AuditLog, User.display_name, Project.name)
        .outerjoin(User, User.id == AuditLog.user_id)
        .outerjoin(Project, Project.id == AuditLog.project_id)
    )
    if conditions.from_ is not None:
        query = query.where(AuditLog.created_at >= conditions.from_)
    if conditions.to is not None:
        query = query.where(AuditLog.created_at < conditions.to)
    if conditions.user_id is not None:
        query = query.where(AuditLog.user_id == conditions.user_id)
    if conditions.action:
        query = query.where(
            AuditLog.action.like(_escape_like(conditions.action) + "%", escape="\\")
        )
    if conditions.project_id is not None:
        query = query.where(AuditLog.project_id == conditions.project_id)
    if conditions.before_id is not None:
        query = query.where(AuditLog.id < conditions.before_id)
    return query


def list_audit_logs(db: Session, conditions: AuditLogFilter, limit: int) -> list[AuditLogRow]:
    """操作ログを、新しい順（id の大きい順）に limit 行まで返す。"""
    rows = db.execute(
        _select_audit_logs(conditions).order_by(AuditLog.id.desc()).limit(limit)
    ).all()
    return [
        AuditLogRow(log, display_name, project_name) for log, display_name, project_name in rows
    ]
