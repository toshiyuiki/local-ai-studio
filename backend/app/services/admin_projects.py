"""プロジェクトとメンバーの管理（管理者向け）。"""

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Select, delete, exists, func, select
from sqlalchemy.orm import Session

from app.db.commit import commit_or_raise, flush_or_raise
from app.models import Project, ProjectMember, User
from app.services.audit import Actor, changed_values, record_audit
from app.services.auth import now

# projects.name の一意制約と、project_members の主キーの名前（db/base.py の名前の付け方による）
PROJECT_NAME_UNIQUE_CONSTRAINT = "uq_projects_name"
PROJECT_MEMBER_PRIMARY_KEY = "pk_project_members"


@dataclass(frozen=True)
class ProjectWithCount:
    """プロジェクトと、メンバーの数。"""

    project: Project
    member_count: int


@dataclass(frozen=True)
class Member:
    """メンバーのユーザーと、追加した日時。"""

    user: User
    joined_at: datetime


def _select_with_count() -> Select[tuple[Project, int]]:
    """プロジェクトと、メンバーの数（無効なユーザーも含む）を取る問い合わせ。"""
    member_count = (
        select(func.count())
        .select_from(ProjectMember)
        .where(ProjectMember.project_id == Project.id)
        .correlate(Project)
        .scalar_subquery()
    )
    return select(Project, member_count)


def list_projects(db: Session) -> list[ProjectWithCount]:
    """プロジェクトの一覧（アーカイブしたものも含む）を、ID の順に返す。"""
    rows = db.execute(_select_with_count().order_by(Project.id)).all()
    return [ProjectWithCount(project=project, member_count=count) for project, count in rows]


def get_project(db: Session, project_id: int) -> ProjectWithCount | None:
    """プロジェクトと、メンバーの数を返す（なければ None）。"""
    row = db.execute(_select_with_count().where(Project.id == project_id)).one_or_none()
    if row is None:
        return None
    project, count = row
    return ProjectWithCount(project=project, member_count=count)


def _name_taken(db: Session, name: str, exclude_id: int | None = None) -> bool:
    """名称が、ほかのプロジェクト（アーカイブしたものも含む）で使われているか。"""
    query = exists().where(Project.name == name)
    if exclude_id is not None:
        query = query.where(Project.id != exclude_id)
    return bool(db.scalar(select(query)))


def _commit_project(db: Session) -> None:
    """コミットする。名称の一意制約に反したら ProjectNameTakenError。"""
    commit_or_raise(db, PROJECT_NAME_UNIQUE_CONSTRAINT, ProjectNameTakenError)


def create_project(
    db: Session,
    actor: Actor,
    name: str,
    description: str,
    *,
    chat: bool,
    image: bool,
    rag: bool,
    image_search: bool,
    model3d: bool,
) -> ProjectWithCount:
    """プロジェクトを作る。名称が使われていれば ProjectNameTakenError。

    actor は操作する管理者（操作ログに記録する）。
    """
    if _name_taken(db, name):
        raise ProjectNameTakenError
    created_at = now()
    project = Project(
        name=name,
        description=description,
        chat_enabled=chat,
        image_enabled=image,
        rag_enabled=rag,
        image_search_enabled=image_search,
        model3d_enabled=model3d,
        is_archived=False,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(project)
    # 操作ログに作ったプロジェクトの ID を入れるため、先にフラッシュする
    flush_or_raise(db, PROJECT_NAME_UNIQUE_CONSTRAINT, ProjectNameTakenError)
    record_audit(
        db,
        actor,
        "admin.project.create",
        project_id=project.id,
        target_type="project",
        target_id=project.id,
        detail={
            "name": name,
            "description": description,
            "features": {
                "chat": chat,
                "image": image,
                "rag": rag,
                "image_search": image_search,
                "model3d": model3d,
            },
        },
    )
    _commit_project(db)
    return ProjectWithCount(project=project, member_count=0)


def update_project(
    db: Session,
    actor: Actor,
    project: Project,
    *,
    name: str | None = None,
    description: str | None = None,
    chat: bool | None = None,
    image: bool | None = None,
    rag: bool | None = None,
    image_search: bool | None = None,
    model3d: bool | None = None,
    is_archived: bool | None = None,
) -> Project:
    """プロジェクトを変更する。None の項目は変えない。

    名称が使われていれば ProjectNameTakenError。
    値が今と違う項目があれば、操作ログ（admin.project.update）を記録する（features は、
    変えた機能だけを入れる）。
    """
    if name is not None and _name_taken(db, name, exclude_id=project.id):
        raise ProjectNameTakenError

    # 操作ログの detail（値を変える前に、今の値と比べる）
    detail: dict[str, object] = changed_values(
        project, {"name": name, "description": description, "is_archived": is_archived}
    )
    features = {
        feature: value
        for feature, value in {
            "chat": chat,
            "image": image,
            "rag": rag,
            "image_search": image_search,
            "model3d": model3d,
        }.items()
        if value is not None and getattr(project, f"{feature}_enabled") != value
    }
    if features:
        detail["features"] = features

    changes = {
        "name": name,
        "description": description,
        "chat_enabled": chat,
        "image_enabled": image,
        "rag_enabled": rag,
        "image_search_enabled": image_search,
        "model3d_enabled": model3d,
        "is_archived": is_archived,
    }
    changed = False
    for attribute, value in changes.items():
        if value is not None:
            setattr(project, attribute, value)
            changed = True
    if changed:
        project.updated_at = now()
    if detail:
        # 何も変わらなかったら記録しない
        record_audit(
            db,
            actor,
            "admin.project.update",
            project_id=project.id,
            target_type="project",
            target_id=project.id,
            detail=detail,
        )
    _commit_project(db)
    return project


def list_members(db: Session, project: Project) -> list[Member]:
    """プロジェクトのメンバー（無効なユーザーも含む）を、追加した順に返す。"""
    rows = db.execute(
        select(User, ProjectMember.created_at)
        .join(ProjectMember, ProjectMember.user_id == User.id)
        .where(ProjectMember.project_id == project.id)
        .order_by(ProjectMember.created_at, User.id)
    ).all()
    return [Member(user=user, joined_at=joined_at) for user, joined_at in rows]


def add_member(db: Session, actor: Actor, project: Project, user_id: int) -> Member:
    """メンバーを追加する。無効なユーザーも追加できる。

    ユーザーがいなければ UserNotFoundError、すでにメンバーなら AlreadyMemberError。
    """
    user = db.get(User, user_id)
    if user is None:
        raise UserNotFoundError
    if db.get(ProjectMember, (project.id, user.id)) is not None:
        raise AlreadyMemberError
    member = ProjectMember(project_id=project.id, user_id=user.id, created_at=now())
    db.add(member)
    record_audit(
        db,
        actor,
        "admin.member.add",
        project_id=project.id,
        target_type="user",
        target_id=user.id,
    )
    # 確認のあとに、同時に来たリクエストが同じユーザーを追加したときは AlreadyMemberError
    commit_or_raise(db, PROJECT_MEMBER_PRIMARY_KEY, AlreadyMemberError)
    return Member(user=user, joined_at=member.created_at)


def remove_member(db: Session, actor: Actor, project: Project, user_id: int) -> None:
    """メンバーから外す（行を削除する）。メンバーでなければ MemberNotFoundError。

    そのユーザーのチャット履歴などのデータは削除しない。
    """
    member = db.get(ProjectMember, (project.id, user_id))
    if member is None:
        raise MemberNotFoundError
    result = db.execute(
        delete(ProjectMember).where(
            ProjectMember.project_id == project.id, ProjectMember.user_id == user_id
        )
    )
    # 確かめたあとに、同時に来たリクエストが先に外していたら（消した行がなければ）記録しない
    if result.rowcount:
        record_audit(
            db,
            actor,
            "admin.member.remove",
            project_id=project.id,
            target_type="user",
            target_id=user_id,
        )
    db.commit()


class ProjectNameTakenError(Exception):
    """プロジェクトの名称がすでに使われている。"""


class UserNotFoundError(Exception):
    """メンバーに追加するユーザーがいない。"""


class AlreadyMemberError(Exception):
    """すでにメンバーである。"""


class MemberNotFoundError(Exception):
    """メンバーではない。"""
