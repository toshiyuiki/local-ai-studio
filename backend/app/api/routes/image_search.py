"""画像検索の API（/api/projects/{project_id}/image-search、
/api/projects/{project_id}/library-images/{image_id}/...、
/api/projects/{project_id}/image-libraries/{library_id}/images）。
25_api_image_search.md の「6.」「11.」。

共通の確認の順番：
1. ログインしている（401）
2. プロジェクトのメンバーで、アーカイブされていない（404。管理者も同じ）
3. プロジェクトで画像検索が有効（403）

検索はこのあと、ライブラリが使えるか（400）→ 画像の大きさ・形式（400。登録と共通の関数）→
image-embedder で特徴を作る（503・400）→ 距離の近い順に探す、の順に行う。
"""

from functools import partial
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.concurrency import run_in_threadpool

from app.api.deps import (
    CurrentUser,
    DbSession,
    ImageEmbedder,
    ImageLibraryId,
    LibraryImageId,
    feature_project,
)
from app.api.errors import IMAGE_LIBRARY_NOT_AVAILABLE_DETAIL, IMAGE_LIBRARY_NOT_FOUND_DETAIL
from app.api.file_responses import binary_content
from app.api.image_embedder import call_image_embedder_or_503
from app.api.library_images import (
    ORIGINAL_CONTENT_TYPES,
    THUMBNAIL_CONTENT_TYPE,
    image_data_bad_request,
    library_image_not_found,
    library_image_response,
)
from app.core.config import get_settings
from app.models import Project
from app.models.image_library import SEARCH_MODE_SIMILAR
from app.schemas.image_search import (
    ImageSearchRequest,
    ImageSearchResponse,
    ImageSearchResult,
    ProjectLibraryImage,
)
from app.services import image_libraries as image_libraries_service
from app.services import image_search as image_search_service
from app.services.audit import AuditActor
from app.services.image_files import (
    ImageTooLargeError,
    UnsupportedImageTypeError,
    check_image_data,
)

router = APIRouter(
    prefix="/projects/{project_id}",
    tags=["image_search"],
    responses={
        401: {"description": "ログインしていない"},
        403: {"description": "プロジェクトで画像検索が無効"},
        404: {"description": "プロジェクトがない・参加していない・アーカイブされている"},
    },
)

# 画像検索が有効なプロジェクト（無効なら 403。deps.py の feature_project）
ImageSearchProject = Annotated[Project, Depends(feature_project("image_search"))]

_IMAGE_NOT_FOUND_DESCRIPTION = (
    "プロジェクトまたは画像がない（使えないライブラリの画像・ready でない画像も）"
)


def _bad_request(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)


@router.post(
    "/image-search",
    response_model=ImageSearchResponse,
    responses={
        400: {
            "description": "使えないライブラリ、画像が 10MB を超える・JPEG・PNG・WebP でない、"
            "画像として読めない・画素数が多すぎる"
        },
        503: {"description": "image-embedder に接続できない・想定しない応答"},
    },
)
async def search_images(
    body: ImageSearchRequest,
    project: ImageSearchProject,
    user: CurrentUser,
    db: DbSession,
    embedder: ImageEmbedder,
) -> ImageSearchResponse:
    """1 枚の画像で、ライブラリの似た画像を近い順に探す。

    問い合わせの画像と結果は保存しない。結果を返せたときだけ操作ログに記録する。
    DB は同期版のため、スレッドで実行する（08_backend_additions.md の「2.」）。
    """
    # image-embedder を呼ぶ前にトランザクションを終えると、行の値が期限切れになるため、
    # 使う値を先に取り出しておく
    project_id = project.id
    actor = AuditActor.of(user)
    if not await run_in_threadpool(
        image_libraries_service.is_available_image_library, db, project_id, body.library_id
    ):
        raise _bad_request(IMAGE_LIBRARY_NOT_AVAILABLE_DETAIL)
    try:
        check_image_data(body.image)
    except (ImageTooLargeError, UnsupportedImageTypeError) as error:
        raise image_data_bad_request(error) from None
    embedding = await call_image_embedder_or_503(partial(embedder.embed, body.image), db)
    # 「ほぼ同じ」の印を付けるのは類似画像の検索だけ（同じキャラの検索では null）
    threshold = get_settings().image_similar_threshold if body.mode == SEARCH_MODE_SIMILAR else None
    try:
        outcome = await run_in_threadpool(
            image_search_service.search,
            db,
            actor,
            project_id=project_id,
            library_id=body.library_id,
            mode=body.mode,
            embedding=image_search_service.query_embedding(body.mode, embedding),
            limit=body.limit,
            threshold=threshold,
        )
    except image_search_service.LibraryNotAvailableError:
        # image-embedder を待つ間に、割り当てを外した・アーカイブした
        raise _bad_request(IMAGE_LIBRARY_NOT_AVAILABLE_DETAIL) from None
    return ImageSearchResponse(
        mode=body.mode,
        threshold=threshold,
        searched_count=outcome.searched_count,
        results=[
            ImageSearchResult(
                image_id=found.image_id,
                name=found.name,
                width=found.width,
                height=found.height,
                score=found.score,
                is_near_duplicate=found.is_near_duplicate,
            )
            for found in outcome.results
        ],
    )


@router.get(
    "/library-images/{image_id}/thumbnail",
    response_class=Response,
    responses={
        200: {
            "description": "サムネイル（WebP のバイト列）",
            "content": binary_content(THUMBNAIL_CONTENT_TYPE),
        },
        404: {"description": _IMAGE_NOT_FOUND_DESCRIPTION},
    },
)
def get_library_image_thumbnail(
    image_id: LibraryImageId, project: ImageSearchProject, db: DbSession
) -> Response:
    """プロジェクトで使えるライブラリの ready の画像のサムネイル（WebP）。"""
    data = image_search_service.get_thumbnail(db, project.id, image_id)
    if data is None:
        raise library_image_not_found()
    return library_image_response(data, THUMBNAIL_CONTENT_TYPE)


@router.get(
    "/library-images/{image_id}/original",
    response_class=Response,
    responses={
        200: {
            "description": "元の画像（登録したバイト列）",
            "content": binary_content(*ORIGINAL_CONTENT_TYPES),
        },
        404: {"description": _IMAGE_NOT_FOUND_DESCRIPTION},
    },
)
def get_library_image_original(
    image_id: LibraryImageId, project: ImageSearchProject, db: DbSession
) -> Response:
    """プロジェクトで使えるライブラリの ready の画像の、元の画像（保存した content_type）。"""
    content = image_search_service.get_original(db, project.id, image_id)
    if content is None:
        raise library_image_not_found()
    return library_image_response(content.data, content.content_type)


@router.get(
    "/image-libraries/{library_id}/images",
    response_model=list[ProjectLibraryImage],
    responses={
        404: {
            "description": "プロジェクトがない・参加していない・アーカイブされている、"
            "ライブラリがない・割り当てていない・アーカイブしている"
        },
    },
)
def list_library_images(
    library_id: ImageLibraryId, project: ImageSearchProject, db: DbSession
) -> list[ProjectLibraryImage]:
    """プロジェクトで使えるライブラリの ready の画像を、登録した順に返す（25 の「11.」）。

    見るだけの操作なので、操作ログは残さない。
    """
    images = image_libraries_service.list_available_library_ready_images(db, project.id, library_id)
    if images is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=IMAGE_LIBRARY_NOT_FOUND_DETAIL
        )
    return [ProjectLibraryImage.model_validate(image) for image in images]
