"""プロジェクトとメンバーの管理の API（/api/admin/projects...）。管理者だけが使える。

プロジェクトで使えるもの（LLM・ナレッジ・画像生成モデル・LoRA・画像ライブラリ）の API は
admin_project_allowances.py（08_backend_additions.md の「12.」の①）。
"""

from fastapi import HTTPException, Response, status

from app.api.deps import (
    CurrentAdmin,
    DbSession,
    ProjectId,
    UserId,
    admin_router,
)
from app.api.errors import (
    ALREADY_MEMBER_DETAIL,
    MEMBER_NOT_FOUND_DETAIL,
    PROJECT_NAME_TAKEN_DETAIL,
    PROJECT_NOT_FOUND_DETAIL,
    USER_NOT_FOUND_DETAIL,
)
from app.models import Project
from app.schemas.admin import (
    AdminProject,
    AdminProjectCreateRequest,
    AdminProjectUpdateRequest,
    ProjectMember,
    ProjectMemberAddRequest,
)
from app.schemas.project import ProjectFeatures
from app.services import admin_projects as admin_projects_service

# ルーターのすべての API で、管理者かを確かめる（一般ユーザーは 403）
router = admin_router("/admin/projects")


def _to_admin_project(item: admin_projects_service.ProjectWithCount) -> AdminProject:
    project = item.project
    return AdminProject(
        id=project.id,
        name=project.name,
        description=project.description,
        features=ProjectFeatures.from_project(project),
        is_archived=project.is_archived,
        member_count=item.member_count,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


def _to_member(member: admin_projects_service.Member) -> ProjectMember:
    user = member.user
    return ProjectMember(
        user_id=user.id,
        login_id=user.login_id,
        display_name=user.display_name,
        role=user.role,
        is_active=user.is_active,
        joined_at=member.joined_at,
    )


def _get_project_with_count_or_404(
    db: DbSession, project_id: int
) -> admin_projects_service.ProjectWithCount:
    """プロジェクトと、メンバーの数を返す。なければ 404。"""
    item = admin_projects_service.get_project(db, project_id)
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=PROJECT_NOT_FOUND_DETAIL)
    return item


def get_project_or_404(db: DbSession, project_id: int) -> Project:
    """プロジェクトだけを返す（メンバーの数は数えない）。なければ 404。"""
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=PROJECT_NOT_FOUND_DETAIL)
    return project


def _name_taken() -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=PROJECT_NAME_TAKEN_DETAIL)


@router.get("", response_model=list[AdminProject])
def list_projects(db: DbSession) -> list[AdminProject]:
    """プロジェクトの一覧（アーカイブしたものも含む。ID の順）。"""
    return [_to_admin_project(item) for item in admin_projects_service.list_projects(db)]


@router.post(
    "",
    response_model=AdminProject,
    status_code=status.HTTP_201_CREATED,
    responses={409: {"description": "名称がすでに使われている"}},
)
def create_project(
    body: AdminProjectCreateRequest, actor: CurrentAdmin, db: DbSession
) -> AdminProject:
    """プロジェクトを作る。"""
    try:
        item = admin_projects_service.create_project(
            db,
            actor,
            body.name,
            body.description,
            features=body.features.model_dump(),
        )
    except admin_projects_service.ProjectNameTakenError:
        raise _name_taken() from None
    return _to_admin_project(item)


@router.get(
    "/{project_id}",
    response_model=AdminProject,
    responses={404: {"description": "プロジェクトがない"}},
)
def get_project(project_id: ProjectId, db: DbSession) -> AdminProject:
    """プロジェクトの情報（アーカイブしたものも含む）。"""
    return _to_admin_project(_get_project_with_count_or_404(db, project_id))


@router.patch(
    "/{project_id}",
    response_model=AdminProject,
    responses={
        404: {"description": "プロジェクトがない"},
        409: {"description": "名称がすでに使われている"},
    },
)
def update_project(
    project_id: ProjectId, body: AdminProjectUpdateRequest, actor: CurrentAdmin, db: DbSession
) -> AdminProject:
    """プロジェクトを変更する。送った項目だけを変える（features も、送った機能だけ）。"""
    # メンバーの数は変更で変わらないため、変更の前に一緒に取得する
    item = _get_project_with_count_or_404(db, project_id)
    # 省略した項目は None のまま（null は型の確認で 422 になる）。features は送った機能だけを渡す
    features = (
        body.features.model_dump(include=body.features.model_fields_set)
        if body.features is not None
        else None
    )
    try:
        admin_projects_service.update_project(
            db,
            actor,
            item.project,
            name=body.name,
            description=body.description,
            features=features,
            is_archived=body.is_archived,
        )
    except admin_projects_service.ProjectNameTakenError:
        raise _name_taken() from None
    # item.project は変更した値を持っている（コミットで値を読み直さない設定のため）
    return _to_admin_project(item)


@router.get(
    "/{project_id}/members",
    response_model=list[ProjectMember],
    responses={404: {"description": "プロジェクトがない"}},
)
def list_members(project_id: ProjectId, db: DbSession) -> list[ProjectMember]:
    """メンバーの一覧（無効なユーザーも含む。追加した順）。"""
    project = get_project_or_404(db, project_id)
    return [_to_member(member) for member in admin_projects_service.list_members(db, project)]


@router.post(
    "/{project_id}/members",
    response_model=ProjectMember,
    status_code=status.HTTP_201_CREATED,
    responses={
        404: {"description": "プロジェクトまたはユーザーがない"},
        409: {"description": "すでにメンバー"},
    },
)
def add_member(
    project_id: ProjectId, body: ProjectMemberAddRequest, actor: CurrentAdmin, db: DbSession
) -> ProjectMember:
    """メンバーを追加する。無効なユーザーも追加できる。"""
    project = get_project_or_404(db, project_id)
    try:
        member = admin_projects_service.add_member(db, actor, project, body.user_id)
    except admin_projects_service.UserNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=USER_NOT_FOUND_DETAIL
        ) from None
    except admin_projects_service.AlreadyMemberError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=ALREADY_MEMBER_DETAIL
        ) from None
    return _to_member(member)


@router.delete(
    "/{project_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses={404: {"description": "プロジェクトがない、またはメンバーではない"}},
)
def remove_member(
    project_id: ProjectId, user_id: UserId, actor: CurrentAdmin, db: DbSession
) -> Response:
    """メンバーから外す。そのユーザーのチャット履歴などのデータは削除しない。"""
    project = get_project_or_404(db, project_id)
    try:
        admin_projects_service.remove_member(db, actor, project, user_id)
    except admin_projects_service.MemberNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=MEMBER_NOT_FOUND_DETAIL
        ) from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)
