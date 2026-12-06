"""画像ライブラリと画像の管理の API（/api/admin/image-libraries...）。管理者だけが使える。

25_api_image_search.md の「3.」。プロジェクトへの割り当ては admin_project_allowances.py に置く。
ナレッジの管理（admin_knowledge_bases.py）と同じ形にそろえる。
"""

from typing import Any

from fastapi import HTTPException, Response, status

from app.api.deps import CurrentAdmin, DbSession, ImageLibraryId, LibraryImageId, admin_router
from app.api.errors import (
    IMAGE_LIBRARY_NAME_TAKEN_DETAIL,
    IMAGE_LIBRARY_NOT_FOUND_DETAIL,
    LIBRARY_IMAGE_NAME_TAKEN_DETAIL,
    LIBRARY_IMAGE_NOT_RETRYABLE_DETAIL,
    LIBRARY_IMAGES_LIMIT_DETAIL,
)
from app.api.file_responses import binary_content
from app.api.library_images import (
    ORIGINAL_CONTENT_TYPES,
    THUMBNAIL_CONTENT_TYPE,
    image_data_bad_request,
    library_image_not_found,
    library_image_response,
)
from app.models import ImageLibrary as ImageLibraryRow
from app.models import LibraryImage as LibraryImageRow
from app.schemas.admin_image_libraries import (
    ImageLibrary,
    ImageLibraryCreate,
    ImageLibraryUpdate,
    LibraryImage,
    LibraryImageCreate,
)
from app.services import image_libraries as image_libraries_service
from app.services import library_images as library_images_service
from app.services.image_files import (
    ImageTooLargeError,
    UnsupportedImageTypeError,
)

# ルーターのすべての API で、管理者かを確かめる（一般ユーザーは 403）
router = admin_router("/admin/image-libraries")

_LIBRARY_NOT_FOUND_RESPONSE: dict[int | str, dict[str, Any]] = {
    404: {"description": "画像ライブラリがない"}
}
_IMAGE_NOT_FOUND_RESPONSE: dict[int | str, dict[str, Any]] = {
    404: {"description": "画像ライブラリがない、または画像がない（ほかのライブラリの画像も）"}
}


def _to_image_library(item: image_libraries_service.ImageLibraryWithCounts) -> ImageLibrary:
    library = item.library
    return ImageLibrary(
        id=library.id,
        name=library.name,
        description=library.description,
        is_archived=library.is_archived,
        image_count=item.image_count,
        project_count=item.project_count,
        created_at=library.created_at,
        updated_at=library.updated_at,
    )


def _library_not_found() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail=IMAGE_LIBRARY_NOT_FOUND_DETAIL
    )


def _get_with_counts_or_404(
    db: DbSession, library_id: int
) -> image_libraries_service.ImageLibraryWithCounts:
    """ライブラリと件数を返す。なければ 404。"""
    item = image_libraries_service.get_image_library(db, library_id)
    if item is None:
        raise _library_not_found()
    return item


def _get_library_or_404(db: DbSession, library_id: int) -> ImageLibraryRow:
    """ライブラリだけを返す（件数は数えない）。なければ 404。"""
    library = db.get(ImageLibraryRow, library_id)
    if library is None:
        raise _library_not_found()
    return library


def _get_image_or_404(db: DbSession, library_id: int, image_id: int) -> LibraryImageRow:
    """ライブラリの画像を返す。ライブラリがなければ「画像ライブラリが見つかりません」の 404、
    画像がない・ほかのライブラリの画像なら「画像が見つかりません」の 404。"""
    _get_library_or_404(db, library_id)
    image = library_images_service.get_image(db, library_id, image_id)
    if image is None:
        raise library_image_not_found()
    return image


def _name_taken() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT, detail=IMAGE_LIBRARY_NAME_TAKEN_DETAIL
    )


# ---- 画像ライブラリ ----


@router.get("", response_model=list[ImageLibrary])
def list_image_libraries(db: DbSession) -> list[ImageLibrary]:
    """画像ライブラリの一覧（アーカイブしたものも含む。ID の順）。"""
    return [_to_image_library(item) for item in image_libraries_service.list_image_libraries(db)]


@router.post(
    "",
    response_model=ImageLibrary,
    status_code=status.HTTP_201_CREATED,
    responses={409: {"description": "名称がすでに使われている"}},
)
def create_image_library(
    body: ImageLibraryCreate, actor: CurrentAdmin, db: DbSession
) -> ImageLibrary:
    """画像ライブラリを作る。"""
    try:
        item = image_libraries_service.create_image_library(db, actor, body.name, body.description)
    except image_libraries_service.ImageLibraryNameTakenError:
        raise _name_taken() from None
    return _to_image_library(item)


@router.get(
    "/{library_id}",
    response_model=ImageLibrary,
    responses=_LIBRARY_NOT_FOUND_RESPONSE,
)
def get_image_library(library_id: ImageLibraryId, db: DbSession) -> ImageLibrary:
    """画像ライブラリの情報（アーカイブしたものも含む）。"""
    return _to_image_library(_get_with_counts_or_404(db, library_id))


@router.patch(
    "/{library_id}",
    response_model=ImageLibrary,
    responses={
        **_LIBRARY_NOT_FOUND_RESPONSE,
        409: {"description": "名称がすでに使われている"},
    },
)
def update_image_library(
    library_id: ImageLibraryId,
    body: ImageLibraryUpdate,
    actor: CurrentAdmin,
    db: DbSession,
) -> ImageLibrary:
    """画像ライブラリを変更する（名称、説明、アーカイブ）。送った項目だけを変える。"""
    # 件数は変更で変わらないため、変更の前に一緒に取得する
    item = _get_with_counts_or_404(db, library_id)
    # 省略した項目は None のまま（null は型の確認で 422 になる）
    try:
        image_libraries_service.update_image_library(
            db,
            actor,
            item.library,
            name=body.name,
            description=body.description,
            is_archived=body.is_archived,
        )
    except image_libraries_service.ImageLibraryNameTakenError:
        raise _name_taken() from None
    # item.library は変更した値を持っている（コミットで値を読み直さない設定のため）
    return _to_image_library(item)


# ---- 画像 ----


@router.get(
    "/{library_id}/images",
    response_model=list[LibraryImage],
    responses=_LIBRARY_NOT_FOUND_RESPONSE,
)
def list_images(library_id: ImageLibraryId, db: DbSession) -> list[LibraryImage]:
    """ライブラリの画像の一覧（登録した順）。画像のバイト列・サムネイル・特徴は含めない。"""
    _get_library_or_404(db, library_id)
    return [
        LibraryImage.model_validate(image)
        for image in library_images_service.list_images(db, library_id)
    ]


@router.post(
    "/{library_id}/images",
    response_model=LibraryImage,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {"description": "JPEG・PNG・WebP でない（名前の拡張子・中身）、または 10MB を超える"},
        **_LIBRARY_NOT_FOUND_RESPONSE,
        409: {"description": "同じ名前の画像がすでにある、または画像が 1,000 枚に達している"},
    },
)
def create_image(
    library_id: ImageLibraryId,
    body: LibraryImageCreate,
    db: DbSession,
    admin: CurrentAdmin,
) -> LibraryImage:
    """画像を登録する（status は pending）。特徴は裏の作業者が作る。

    アーカイブしたライブラリにも登録できる。
    """
    _get_library_or_404(db, library_id)
    try:
        image = library_images_service.create_image(db, library_id, body.name, body.data, admin)
    except (UnsupportedImageTypeError, ImageTooLargeError) as error:
        raise image_data_bad_request(error) from None
    except library_images_service.LibraryImageNameTakenError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=LIBRARY_IMAGE_NAME_TAKEN_DETAIL
        ) from None
    except library_images_service.LibraryImagesLimitError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=LIBRARY_IMAGES_LIMIT_DETAIL
        ) from None
    return LibraryImage.model_validate(image)


@router.delete(
    "/{library_id}/images/{image_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=_IMAGE_NOT_FOUND_RESPONSE,
)
def delete_image(
    library_id: ImageLibraryId, image_id: LibraryImageId, actor: CurrentAdmin, db: DbSession
) -> Response:
    """画像を削除する。特徴を作っている途中でも削除できる。"""
    image = _get_image_or_404(db, library_id, image_id)
    library_images_service.delete_image(db, actor, image)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{library_id}/images/{image_id}/retry",
    response_model=LibraryImage,
    responses={
        **_IMAGE_NOT_FOUND_RESPONSE,
        409: {"description": "error でない画像"},
    },
)
def retry_image(
    library_id: ImageLibraryId,
    image_id: LibraryImageId,
    actor: CurrentAdmin,
    db: DbSession,
) -> LibraryImage:
    """error の画像を pending に戻し、特徴をやり直す（本文は {}）。"""
    image = _get_image_or_404(db, library_id, image_id)
    try:
        image = library_images_service.retry_image(db, actor, image)
    except library_images_service.LibraryImageNotFoundError:
        raise library_image_not_found() from None
    except library_images_service.LibraryImageNotRetryableError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=LIBRARY_IMAGE_NOT_RETRYABLE_DETAIL
        ) from None
    return LibraryImage.model_validate(image)


@router.get(
    "/{library_id}/images/{image_id}/thumbnail",
    response_class=Response,
    responses={
        200: {
            "description": "サムネイル（WebP のバイト列）",
            "content": binary_content(THUMBNAIL_CONTENT_TYPE),
        },
        404: {
            "description": "画像ライブラリがない、または画像がない"
            "（ほかのライブラリの画像・ready でない画像も）"
        },
    },
)
def get_thumbnail(library_id: ImageLibraryId, image_id: LibraryImageId, db: DbSession) -> Response:
    """サムネイル（WebP）。ready の画像だけ。同じ ID の画像は変わらないため、ブラウザに持たせる。"""
    _get_library_or_404(db, library_id)
    data = library_images_service.get_thumbnail(db, library_id, image_id)
    if data is None:
        raise library_image_not_found()
    return library_image_response(data, THUMBNAIL_CONTENT_TYPE)


@router.get(
    "/{library_id}/images/{image_id}/original",
    response_class=Response,
    responses={
        200: {
            "description": "元の画像（登録したバイト列）",
            "content": binary_content(*ORIGINAL_CONTENT_TYPES),
        },
        **_IMAGE_NOT_FOUND_RESPONSE,
    },
)
def get_original(library_id: ImageLibraryId, image_id: LibraryImageId, db: DbSession) -> Response:
    """元の画像（保存した content_type で返す）。状態を問わない。"""
    _get_library_or_404(db, library_id)
    content = library_images_service.get_original(db, library_id, image_id)
    if content is None:
        raise library_image_not_found()
    return library_image_response(content.data, content.content_type)
