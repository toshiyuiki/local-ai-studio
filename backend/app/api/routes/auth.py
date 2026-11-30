"""認証の API（/api/auth/...）。"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import (
    NOT_AUTHENTICATED_DETAIL,
    SESSION_COOKIE_NAME,
    CurrentUser,
    DbSession,
    get_session_token,
)
from app.models import User
from app.schemas.auth import (
    LoginRequest,
    MeProject,
    MeResponse,
    MeUser,
    PasswordChangeRequest,
)
from app.schemas.project import ProjectFeatures
from app.schemas.usage import UsagePeriodQuery, UsageReport
from app.services import auth as auth_service
from app.services import usage as usage_service
from app.services.projects import list_my_projects

router = APIRouter(prefix="/auth", tags=["auth"])

LOGIN_FAILED_DETAIL = "ログイン ID またはパスワードが違います"
CURRENT_PASSWORD_MISMATCH_DETAIL = "今のパスワードが違います"

SessionToken = Annotated[str | None, Depends(get_session_token)]


def _build_me(db: Session, user: User) -> MeResponse:
    """自分の情報を作る。プロジェクトは、参加しているアーカイブされていないもの（名前の順）。"""
    projects = [
        MeProject(id=project.id, name=project.name, features=ProjectFeatures.from_project(project))
        for project in list_my_projects(db, user)
    ]
    return MeResponse(user=MeUser.model_validate(user), projects=projects)


def _set_session_cookie(response: Response, token: str) -> None:
    """セッションの Cookie を設定する。開発環境は http のため Secure は付けない。"""
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=int(auth_service.SESSION_LIFETIME.total_seconds()),
        path="/",
        httponly=True,
        samesite="lax",
    )


def _delete_session_cookie(response: Response) -> None:
    """セッションの Cookie を消す（設定したときと同じ属性で消す）。"""
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/", httponly=True, samesite="lax")


@router.post(
    "/login",
    response_model=MeResponse,
    responses={401: {"description": "ログイン ID・パスワードが違う、またはユーザーが無効"}},
)
def login(
    body: LoginRequest, response: Response, db: DbSession, old_token: SessionToken
) -> MeResponse:
    """ログインする。成功したら Cookie を設定し、自分の情報を返す。"""
    try:
        user, token = auth_service.login(db, body.login_id, body.password, old_token)
    except auth_service.LoginFailedError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail=LOGIN_FAILED_DETAIL
        ) from None
    _set_session_cookie(response, token)
    return _build_me(db, user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(db: DbSession, token: SessionToken) -> Response:
    """ログアウトする。セッションを削除し、Cookie を消す。ログインしていなくても 204。"""
    auth_service.logout(db, token)
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    _delete_session_cookie(response)
    return response


@router.get(
    "/me", response_model=MeResponse, responses={401: {"description": "ログインしていない"}}
)
def me(user: CurrentUser, db: DbSession) -> MeResponse:
    """自分の情報を返す。"""
    return _build_me(db, user)


@router.get(
    "/me/usage",
    response_model=UsageReport,
    responses={401: {"description": "ログインしていない"}},
)
def my_usage(
    query: Annotated[UsagePeriodQuery, Query()], user: CurrentUser, db: DbSession
) -> UsageReport:
    """自分の利用量（プロジェクトごと。24_api_usage_audit.md の「2.」）。

    集計は管理者の /api/admin/usage と同じで、ユーザーをログイン中のユーザーに固定する。
    メンバーから外れたプロジェクト・アーカイブしたプロジェクトの分も返す。
    見るだけの操作のため、操作ログは記録しない。
    """
    conditions = usage_service.UsageFilter(from_=query.from_, to=query.to, user_id=user.id)
    return UsageReport.model_validate(usage_service.summarize_usage(db, conditions))


@router.put(
    "/password",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        400: {"description": "今のパスワードが違う"},
        401: {"description": "ログインしていない"},
    },
)
def change_password(
    body: PasswordChangeRequest, user: CurrentUser, db: DbSession, token: SessionToken
) -> Response:
    """自分のパスワードを変更する。いま使っているセッション以外の、自分のセッションを削除する。"""
    # get_current_user を通っているため、token は必ずある。
    # 型を絞るための確認（python -O でも消えないよう、assert は使わない）
    if token is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail=NOT_AUTHENTICATED_DETAIL
        )
    try:
        auth_service.change_password(db, user, token, body.current_password, body.new_password)
    except auth_service.CurrentPasswordMismatchError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=CURRENT_PASSWORD_MISMATCH_DETAIL
        ) from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)
