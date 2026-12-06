"""API の共通の依存関係：get_current_user（ログイン必須）、require_admin（管理者のみ）、
get_my_project（参加しているプロジェクト）、
feature_project（機能が有効なプロジェクト）。

管理者の API のルーターを作る admin_router も置く。
"""

from collections.abc import Callable
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Request, status
from fastapi.security import APIKeyCookie
from sqlalchemy.orm import Session

from app.api.errors import FEATURE_DISABLED_DETAIL, PROJECT_NOT_FOUND_DETAIL
from app.db.base import BIGINT_MAX
from app.db.session import get_db
from app.models import Project, User
from app.models.project import Feature, feature_column
from app.models.user import ROLE_ADMIN
from app.services import projects as projects_service
from app.services.auth import get_user_by_session
from app.services.comfyui import ComfyUIClient
from app.services.forma_runner import FormaRunnerClient
from app.services.image_embedder import ImageEmbedderClient
from app.services.ollama import OllamaClient
from app.services.voice_client import VoiceClient

# セッションの ID を入れる Cookie の名前
SESSION_COOKIE_NAME = "las_session"

# Cookie からセッションの ID を読む。ないときの扱いは get_current_user で決めるため、
# 自動でエラーにしない（API ドキュメントに認証方式を表示するためにも使う）
session_cookie = APIKeyCookie(name=SESSION_COOKIE_NAME, auto_error=False)

NOT_AUTHENTICATED_DETAIL = "ログインしてください"
FORBIDDEN_DETAIL = "この操作をする権限がありません"


def get_session_token(token: Annotated[str | None, Depends(session_cookie)]) -> str | None:
    """リクエストの Cookie にあるセッションの ID を返す（なければ None）。"""
    return token or None


def get_current_user(
    token: Annotated[str | None, Depends(get_session_token)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    """ログイン中のユーザーを返す。ログインしていない・期限切れ・無効なユーザーは 401。"""
    user = get_user_by_session(db, token) if token else None
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail=NOT_AUTHENTICATED_DETAIL
        )
    return user


def require_admin(user: Annotated[User, Depends(get_current_user)]) -> User:
    """管理者だけを通す。一般ユーザーは 403。"""
    if user.role != ROLE_ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=FORBIDDEN_DETAIL)
    return user


def get_ollama_client(request: Request) -> OllamaClient:
    """Ollama を呼ぶクライアントを返す（テストでは dependency_overrides で偽物に差し替える）。

    HTTP クライアントは、起動時の処理（app/main.py の lifespan）で1つ作ったものを使う。
    """
    return OllamaClient(request.app.state.ollama_http)


def get_comfyui_client(request: Request) -> ComfyUIClient:
    """ComfyUI を呼ぶクライアントを返す（テストでは dependency_overrides で偽物に差し替える）。

    HTTP クライアントは、起動時の処理（app/main.py の lifespan）で1つ作ったものを使う。
    """
    return ComfyUIClient(request.app.state.comfyui_http)


def get_image_embedder_client(request: Request) -> ImageEmbedderClient:
    """image-embedder を呼ぶクライアントを返す。

    テストでは dependency_overrides で偽物に差し替える。
    HTTP クライアントは、起動時の処理（app/main.py の lifespan）で1つ作ったものを使う。
    """
    return ImageEmbedderClient(request.app.state.image_embedder_http)


def get_forma_runner_client(request: Request) -> FormaRunnerClient:
    """forma-runner を呼ぶクライアントを返す。

    テストでは dependency_overrides で偽物に差し替える。
    HTTP クライアントは、起動時の処理（app/main.py の lifespan）で1つ作ったものを使う。
    """
    return FormaRunnerClient(request.app.state.forma_runner_http)


def get_voice_client(request: Request) -> VoiceClient:
    """voice を呼ぶクライアントを返す。

    テストでは dependency_overrides で偽物に差し替える。
    HTTP クライアントは、起動時の処理（app/main.py の lifespan）で1つ作ったものを使う。
    """
    return VoiceClient(request.app.state.voice_http)


def admin_router(prefix: str) -> APIRouter:
    """管理者の API（/api/admin/...）のルーターを作る。

    ルーターのすべての API で、管理者かを確かめる（一般ユーザーは 403）。
    """
    return APIRouter(
        prefix=prefix,
        tags=["admin"],
        dependencies=[Depends(require_admin)],
        responses={
            401: {"description": "ログインしていない"},
            403: {"description": "管理者ではない"},
        },
    )


DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]
# 管理者のユーザー（require_admin を通す）。Pydantic の AdminUser（管理者向けのユーザーの情報）と
# 名前が重ならないよう、CurrentAdmin にする
CurrentAdmin = Annotated[User, Depends(require_admin)]
Ollama = Annotated[OllamaClient, Depends(get_ollama_client)]
ComfyUI = Annotated[ComfyUIClient, Depends(get_comfyui_client)]
ImageEmbedder = Annotated[ImageEmbedderClient, Depends(get_image_embedder_client)]
FormaRunner = Annotated[FormaRunnerClient, Depends(get_forma_runner_client)]
Voice = Annotated[VoiceClient, Depends(get_voice_client)]

# パスの ID。DB の ID の範囲（1〜bigint の最大値）の外は 422 にする（DB のエラーを防ぐため）
ProjectId = Annotated[int, Path(ge=1, le=BIGINT_MAX)]
UserId = Annotated[int, Path(ge=1, le=BIGINT_MAX)]
ConversationId = Annotated[int, Path(ge=1, le=BIGINT_MAX)]
KnowledgeBaseId = Annotated[int, Path(ge=1, le=BIGINT_MAX)]
DocumentId = Annotated[int, Path(ge=1, le=BIGINT_MAX)]
ImageGenerationId = Annotated[int, Path(ge=1, le=BIGINT_MAX)]
GeneratedImageId = Annotated[int, Path(ge=1, le=BIGINT_MAX)]
ImageLibraryId = Annotated[int, Path(ge=1, le=BIGINT_MAX)]
LibraryImageId = Annotated[int, Path(ge=1, le=BIGINT_MAX)]
Model3dItemId = Annotated[int, Path(ge=1, le=BIGINT_MAX)]
SoundGenerationId = Annotated[int, Path(ge=1, le=BIGINT_MAX)]
VoiceGenerationId = Annotated[int, Path(ge=1, le=BIGINT_MAX)]


def get_my_project(project_id: ProjectId, user: CurrentUser, db: DbSession) -> Project:
    """参加している、アーカイブされていないプロジェクトを返す。

    参加していない・アーカイブされたプロジェクトは、存在を知らせないため 404。
    管理者も、参加していなければ 404（40_auth_permission.md の Q3）。
    """
    project = projects_service.get_my_project(db, user, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=PROJECT_NOT_FOUND_DETAIL)
    return project


# 参加しているプロジェクト（get_my_project を通す）
MyProject = Annotated[Project, Depends(get_my_project)]


def feature_project(
    feature: Feature,
) -> Callable[[Project], Project]:
    """機能（チャット・画像生成・RAG・画像検索・3D モデル・効果音・ボイス）が有効な
    プロジェクトを返す依存関係を作る。

    参加していない・アーカイブされたプロジェクトは 404（管理者も同じ。get_my_project）。
    機能が無効なら 403（過去の会話・生成も見られない）。
    作った関数は、機能ごとに1つだけ作ってモジュールの値にする（FastAPI が同じリクエストの中で
    結果を使い回せるように）。
    """
    attribute = feature_column(feature)

    def get_feature_project(project: MyProject) -> Project:
        if not getattr(project, attribute):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail=FEATURE_DISABLED_DETAIL
            )
        return project

    return get_feature_project
