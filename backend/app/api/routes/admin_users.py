"""ユーザーの管理の API（/api/admin/users...）。管理者だけが使える。"""

from fastapi import HTTPException, status

from app.api.deps import CurrentAdmin, DbSession, UserId, admin_router
from app.api.errors import (
    LAST_ADMIN_DETAIL,
    LOGIN_ID_TAKEN_DETAIL,
    SELF_LOCKOUT_DETAIL,
    USER_NOT_FOUND_DETAIL,
)
from app.models import User
from app.schemas.admin import (
    AdminUser,
    AdminUserCreateRequest,
    AdminUserDetail,
    AdminUserProject,
    AdminUserUpdateRequest,
)
from app.services import admin_users as users_service

# ルーターのすべての API で、管理者かを確かめる（一般ユーザーは 403）
router = admin_router("/admin/users")


def _get_user_or_404(db: DbSession, user_id: int) -> User:
    user = users_service.get_user(db, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=USER_NOT_FOUND_DETAIL)
    return user


@router.get("", response_model=list[AdminUser])
def list_users(db: DbSession) -> list[AdminUser]:
    """ユーザーの一覧（無効なユーザーも含む。ID の順）。"""
    return [AdminUser.model_validate(user) for user in users_service.list_users(db)]


@router.post(
    "",
    response_model=AdminUser,
    status_code=status.HTTP_201_CREATED,
    responses={409: {"description": "ログイン ID がすでに使われている"}},
)
def create_user(body: AdminUserCreateRequest, actor: CurrentAdmin, db: DbSession) -> AdminUser:
    """ユーザーを作る。"""
    try:
        user = users_service.create_user(
            db, actor, body.login_id, body.display_name, body.password, body.role
        )
    except users_service.LoginIdTakenError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=LOGIN_ID_TAKEN_DETAIL
        ) from None
    return AdminUser.model_validate(user)


@router.get(
    "/{user_id}",
    response_model=AdminUserDetail,
    responses={404: {"description": "ユーザーがない"}},
)
def get_user(user_id: UserId, db: DbSession) -> AdminUserDetail:
    """ユーザーの情報と、参加しているプロジェクト（アーカイブしたものも含む。追加した順）。"""
    user = _get_user_or_404(db, user_id)
    projects = [
        AdminUserProject(
            id=item.project.id,
            name=item.project.name,
            is_archived=item.project.is_archived,
            joined_at=item.joined_at,
        )
        for item in users_service.list_user_projects(db, user)
    ]
    return AdminUserDetail(**AdminUser.model_validate(user).model_dump(), projects=projects)


@router.patch(
    "/{user_id}",
    response_model=AdminUser,
    responses={
        400: {"description": "自分自身の無効化・ロールの変更、または有効な管理者がいなくなる"},
        404: {"description": "ユーザーがない"},
    },
)
def update_user(
    user_id: UserId, body: AdminUserUpdateRequest, actor: CurrentAdmin, db: DbSession
) -> AdminUser:
    """ユーザーを変更する。送った項目だけを変える。"""
    target = _get_user_or_404(db, user_id)
    # 省略した項目は None のまま（null は型の確認で 422 になる）
    try:
        user = users_service.update_user(
            db,
            actor,
            target,
            display_name=body.display_name,
            role=body.role,
            is_active=body.is_active,
            password=body.password,
        )
    except users_service.SelfLockoutError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=SELF_LOCKOUT_DETAIL
        ) from None
    except users_service.LastAdminError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=LAST_ADMIN_DETAIL
        ) from None
    return AdminUser.model_validate(user)
