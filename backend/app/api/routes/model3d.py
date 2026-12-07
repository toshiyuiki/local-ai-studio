"""3D モデルの API（/api/projects/{project_id}/model3d-items...・model3d-guide）。
26_api_model3d.md の「4.」。

共通の確認の順番：
1. ログインしている（401）
2. プロジェクトのメンバーで、アーカイブされていない（404。管理者も同じ）
3. プロジェクトで 3D モデルが有効（403。無効にしたあとは、過去の 3D モデルも見られない）
4. 3D モデルがこのプロジェクトの自分のもので、削除されていない（404。ほかのユーザーのものも 404）

3D モデルは forma-runner がその場で作る（ジョブにしない）。成功したものだけを保存する。
"""

from functools import partial
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, FormaRunner, Model3dItemId, feature_project
from app.api.errors import MODEL3D_ITEM_NOT_FOUND_DETAIL
from app.api.file_responses import IMMUTABLE_FILE_CACHE_CONTROL, binary_content
from app.api.forma_runner import call_forma_runner_or_503
from app.models import Model3dItem as Model3dItemRow
from app.models import Project, User
from app.schemas.model3d import (
    Model3dItem,
    Model3dItemCreateRequest,
    Model3dItemSummary,
    Model3dItemUpdateRequest,
)
from app.services import model3d_items as model3d_service
from app.services.audit import AuditActor

# ファイルの形式（26_api_model3d.md の「4.」）
PREVIEW_CONTENT_TYPE = "image/png"
GLB_CONTENT_TYPE = "model/gltf-binary"
STL_CONTENT_TYPE = "model/stl"

_COMMON_RESPONSES: dict[int | str, dict[str, str]] = {
    401: {"description": "ログインしていない"},
    403: {"description": "プロジェクトで 3D モデルが無効"},
    404: {"description": "プロジェクトがない・参加していない・アーカイブされている"},
}
_ITEM_NOT_FOUND_DESCRIPTION = (
    "プロジェクトまたは 3D モデルがない（ほかのユーザーのもの・削除したものも）"
)
_UNAVAILABLE_RESPONSE: dict[str, str] = {
    "description": "forma-runner に接続できない・想定しない応答"
}

router = APIRouter(prefix="/projects/{project_id}", tags=["model3d"], responses=_COMMON_RESPONSES)

# 3D モデルが有効なプロジェクト（無効なら 403。deps.py の feature_project）
Model3dProject = Annotated[Project, Depends(feature_project("model3d"))]


def _item_not_found() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail=MODEL3D_ITEM_NOT_FOUND_DETAIL
    )


def _find_my_item(
    db: Session, project: Project, user: User, item_id: int, *, with_script: bool
) -> Model3dItemRow:
    """このプロジェクトの自分の 3D モデルで、削除していないものを返す。なければ 404。"""
    item = model3d_service.get_item(db, project.id, user.id, item_id, with_script=with_script)
    if item is None:
        raise _item_not_found()
    return item


def get_my_item(
    item_id: Model3dItemId, project: Model3dProject, user: CurrentUser, db: DbSession
) -> Model3dItemRow:
    """このプロジェクトの自分の 3D モデル（台本を含む）。なければ 404。"""
    return _find_my_item(db, project, user, item_id, with_script=True)


def get_my_item_without_script(
    item_id: Model3dItemId, project: Model3dProject, user: CurrentUser, db: DbSession
) -> Model3dItemRow:
    """get_my_item と同じだが、台本を読まない（削除のように台本を使わないとき）。なければ 404。"""
    return _find_my_item(db, project, user, item_id, with_script=False)


MyItem = Annotated[Model3dItemRow, Depends(get_my_item)]
MyItemWithoutScript = Annotated[Model3dItemRow, Depends(get_my_item_without_script)]


def _file_response(data: bytes | None, content_type: str) -> Response:
    """ファイルのバイト列を、ブラウザに持たせる形で返す。なければ 404。"""
    if data is None:
        raise _item_not_found()
    return Response(
        content=data,
        media_type=content_type,
        headers={"Cache-Control": IMMUTABLE_FILE_CACHE_CONTROL},
    )


@router.get("/model3d-items", response_model=list[Model3dItemSummary])
def list_model3d_items(
    project: Model3dProject, user: CurrentUser, db: DbSession
) -> list[Model3dItemSummary]:
    """自分の 3D モデルの一覧（新しい順）。台本は含めない。"""
    items = model3d_service.list_items(db, project.id, user.id)
    return [Model3dItemSummary.from_row(item) for item in items]


@router.post(
    "/model3d-items",
    response_model=Model3dItem,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {"description": "台本から 3D モデルを作れない（エラー・時間切れ・大きすぎるなど）"},
        503: _UNAVAILABLE_RESPONSE,
    },
)
async def create_model3d_item(
    body: Model3dItemCreateRequest,
    project: Model3dProject,
    user: CurrentUser,
    db: DbSession,
    forma: FormaRunner,
) -> Model3dItem:
    """台本から 3D モデルを作って保存する。作れなかったら保存しない。

    確認の順番：共通の確認 → 422 → forma-runner（400・503）。
    DB は同期版のため、スレッドで実行する（08_backend_additions.md の「2.」）。
    """
    # forma-runner を呼ぶ前にトランザクションを終えると、行の値が期限切れになるため、
    # 使う値を先に取り出しておく
    project_id = project.id
    actor = AuditActor.of(user)
    result = await call_forma_runner_or_503(partial(forma.evaluate, body.script), db)
    item = await run_in_threadpool(
        model3d_service.create_item, db, project_id, actor, body.title, body.script, result
    )
    return Model3dItem.from_row(item)


@router.get(
    "/model3d-items/{item_id}",
    response_model=Model3dItem,
    responses={404: {"description": _ITEM_NOT_FOUND_DESCRIPTION}},
)
def get_model3d_item(item: MyItem) -> Model3dItem:
    """3D モデルの情報（台本を含む）。"""
    return Model3dItem.from_row(item)


@router.patch(
    "/model3d-items/{item_id}",
    response_model=Model3dItem,
    responses={404: {"description": _ITEM_NOT_FOUND_DESCRIPTION}},
)
def update_model3d_item(
    body: Model3dItemUpdateRequest, user: CurrentUser, item: MyItem, db: DbSession
) -> Model3dItem:
    """名前を変える（台本は変えられない）。"""
    renamed = model3d_service.rename_item(db, user, item, body.title)
    return Model3dItem.from_row(renamed)


@router.delete(
    "/model3d-items/{item_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses={404: {"description": _ITEM_NOT_FOUND_DESCRIPTION}},
)
def delete_model3d_item(user: CurrentUser, item: MyItemWithoutScript, db: DbSession) -> Response:
    """削除する（削除した日時を入れるだけで、データは残す）。"""
    model3d_service.delete_item(db, user, item)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/model3d-items/{item_id}/preview",
    response_class=Response,
    responses={
        200: {
            "description": "プレビューの画像（PNG。4 方向を 1 枚に並べたもの）",
            "content": binary_content(PREVIEW_CONTENT_TYPE),
        },
        404: {"description": _ITEM_NOT_FOUND_DESCRIPTION},
    },
)
def get_model3d_preview(
    item_id: Model3dItemId, project: Model3dProject, user: CurrentUser, db: DbSession
) -> Response:
    """プレビューの画像（PNG）。"""
    data = model3d_service.get_preview(db, project.id, user.id, item_id)
    return _file_response(data, PREVIEW_CONTENT_TYPE)


@router.get(
    "/model3d-items/{item_id}/glb",
    response_class=Response,
    responses={
        200: {"description": "GLB のバイト列", "content": binary_content(GLB_CONTENT_TYPE)},
        404: {"description": _ITEM_NOT_FOUND_DESCRIPTION},
    },
)
def get_model3d_glb(
    item_id: Model3dItemId, project: Model3dProject, user: CurrentUser, db: DbSession
) -> Response:
    """GLB。"""
    data = model3d_service.get_glb(db, project.id, user.id, item_id)
    return _file_response(data, GLB_CONTENT_TYPE)


@router.get(
    "/model3d-items/{item_id}/stl",
    response_class=Response,
    responses={
        200: {
            "description": "STL のバイト列（バイナリ。GLB から作る）",
            "content": binary_content(STL_CONTENT_TYPE),
        },
        404: {"description": _ITEM_NOT_FOUND_DESCRIPTION},
        503: _UNAVAILABLE_RESPONSE,
    },
)
async def get_model3d_stl(
    item_id: Model3dItemId,
    project: Model3dProject,
    user: CurrentUser,
    db: DbSession,
    forma: FormaRunner,
) -> Response:
    """STL（保存せず、forma-runner で GLB から作る）。"""
    glb = await run_in_threadpool(model3d_service.get_glb, db, project.id, user.id, item_id)
    if glb is None:
        raise _item_not_found()
    data = await call_forma_runner_or_503(partial(forma.convert_to_stl, glb), db)
    return _file_response(data, STL_CONTENT_TYPE)


@router.get(
    "/model3d-guide",
    response_class=PlainTextResponse,
    responses={
        200: {
            "description": "LLM 用の説明（Forma の言語の説明と注意）",
            "content": {"text/plain": {"schema": {"type": "string"}}},
        },
        503: _UNAVAILABLE_RESPONSE,
    },
)
async def get_model3d_guide(
    project: Model3dProject, db: DbSession, forma: FormaRunner
) -> PlainTextResponse:
    """LLM 用の説明（forma-runner の GET /guide をそのまま返す）。"""
    text = await call_forma_runner_or_503(forma.guide, db)
    return PlainTextResponse(text, media_type="text/plain; charset=utf-8")
