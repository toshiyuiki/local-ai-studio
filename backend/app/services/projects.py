"""参加しているプロジェクトの取得（ログインしたユーザー向け）。"""

from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Project, ProjectMember, User


def list_my_projects(db: Session, user: User) -> Sequence[Project]:
    """ユーザーが参加している、アーカイブされていないプロジェクトを、名前の順に返す。

    管理者も、参加しているプロジェクトだけを返す（40_auth_permission.md の Q3）。
    """
    return db.scalars(
        select(Project)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(ProjectMember.user_id == user.id, Project.is_archived.is_(False))
        .order_by(Project.name, Project.id)
    ).all()


def get_my_project(db: Session, user: User, project_id: int) -> Project | None:
    """ユーザーが参加している、アーカイブされていないプロジェクトを返す。

    存在しない・参加していない・アーカイブされたときは None（呼び出し側で 404 にする）。
    """
    return db.scalars(
        select(Project)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(
            Project.id == project_id,
            ProjectMember.user_id == user.id,
            Project.is_archived.is_(False),
        )
    ).one_or_none()
