"""ユーザーの管理（管理者向け）：一覧、作成、詳細、変更。"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import delete, exists, select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.commit import commit_or_raise, flush_or_raise
from app.models import Project, ProjectMember, User, UserSession
from app.models.user import ROLE_ADMIN, ROLE_USER
from app.services.audit import changed_values, record_audit
from app.services.auth import now

# users.login_id の一意制約の名前（db/base.py の名前の付け方による）
LOGIN_ID_UNIQUE_CONSTRAINT = "uq_users_login_id"


@dataclass(frozen=True)
class UserProject:
    """ユーザーが参加しているプロジェクトと、追加した日時。"""

    project: Project
    joined_at: datetime


def list_users(db: Session) -> Sequence[User]:
    """ユーザーの一覧（無効なユーザーも含む）を、ID の順に返す。"""
    return db.scalars(select(User).order_by(User.id)).all()


def get_user(db: Session, user_id: int) -> User | None:
    """ユーザーを返す（なければ None）。"""
    return db.get(User, user_id)


def list_user_projects(db: Session, user: User) -> list[UserProject]:
    """ユーザーが参加しているプロジェクト（アーカイブしたものも含む）を、追加した順に返す。"""
    rows = db.execute(
        select(Project, ProjectMember.created_at)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(ProjectMember.user_id == user.id)
        .order_by(ProjectMember.created_at, Project.id)
    ).all()
    return [UserProject(project=project, joined_at=joined_at) for project, joined_at in rows]


def create_user(
    db: Session, actor: User, login_id: str, display_name: str, password: str, role: str
) -> User:
    """ユーザーを作る。ログイン ID が使われていれば（無効なユーザーも含む）LoginIdTakenError。

    actor は操作する管理者（操作ログに記録する）。
    """
    if db.scalar(select(exists().where(User.login_id == login_id))):
        raise LoginIdTakenError
    created_at = now()
    user = User(
        login_id=login_id,
        display_name=display_name,
        password_hash=hash_password(password),
        role=role,
        is_active=True,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(user)
    # 確認のあとに、同時に来たリクエストが同じログイン ID で作ったときは LoginIdTakenError。
    # 操作ログに作ったユーザーの ID を入れるため、先にフラッシュする
    flush_or_raise(db, LOGIN_ID_UNIQUE_CONSTRAINT, LoginIdTakenError)
    record_audit(
        db,
        actor,
        "admin.user.create",
        target_type="user",
        target_id=user.id,
        detail={"login_id": login_id, "display_name": display_name, "role": role},
    )
    commit_or_raise(db, LOGIN_ID_UNIQUE_CONSTRAINT, LoginIdTakenError)
    return user


def update_user(
    db: Session,
    actor: User,
    target: User,
    *,
    display_name: str | None = None,
    role: str | None = None,
    is_active: bool | None = None,
    password: str | None = None,
) -> User:
    """ユーザーを変更する。None の項目は変えない。actor は操作する管理者。

    - 自分自身を無効化する・自分のロールを user にする：SelfLockoutError
    - 有効な管理者が1人もいなくなる：LastAdminError
    - 無効化したとき・パスワードを再設定したときは、そのユーザーのセッションをすべて削除する
    """
    if actor.id == target.id and (is_active is False or role == ROLE_USER):
        raise SelfLockoutError

    if role is not None or is_active is not None:
        new_role = role if role is not None else target.role
        new_active = is_active if is_active is not None else target.is_active
        _ensure_admin_remains(db, target, new_role, new_active)

    # 操作ログの detail（送った項目のうち、値が今と違うもの。パスワードは値を入れない）
    detail: dict[str, object] = changed_values(
        target, {"display_name": display_name, "role": role, "is_active": is_active}
    )
    if password is not None:
        detail["password_reset"] = True

    changed = False
    if display_name is not None:
        target.display_name = display_name
        changed = True
    if role is not None:
        target.role = role
        changed = True
    if is_active is not None:
        target.is_active = is_active
        changed = True
    if password is not None:
        target.password_hash = hash_password(password)
        changed = True

    if is_active is False or password is not None:
        db.execute(delete(UserSession).where(UserSession.user_id == target.id))
    if changed:
        target.updated_at = now()
    if detail:
        # 何も変わらなかったら記録しない
        record_audit(
            db, actor, "admin.user.update", target_type="user", target_id=target.id, detail=detail
        )
    db.commit()
    return target


def _ensure_admin_remains(db: Session, target: User, new_role: str, new_active: bool) -> None:
    """変更のあとに、有効な管理者が1人以上残るかを確かめる。残らなければ LastAdminError。

    別の管理者を変更するリクエストが同時に来ても、両方が通って管理者が0人にならないよう、
    有効な管理者の行をロックしてから数える（ロックはコミットまで続く）。
    """
    admin_ids = set(
        db.scalars(
            select(User.id)
            .where(User.role == ROLE_ADMIN, User.is_active.is_(True))
            .with_for_update()
        ).all()
    )
    admin_ids.discard(target.id)
    if new_role == ROLE_ADMIN and new_active:
        admin_ids.add(target.id)
    if not admin_ids:
        db.rollback()
        raise LastAdminError


class LoginIdTakenError(Exception):
    """ログイン ID がすでに使われている。"""


class SelfLockoutError(Exception):
    """自分自身を無効化する、または自分のロールを user にしようとした。"""


class LastAdminError(Exception):
    """有効な管理者が1人もいなくなる変更をしようとした。"""
