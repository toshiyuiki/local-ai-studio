"""画像生成の API（/api/projects/{project_id}/image-generations...、
/api/projects/{project_id}/generated-images/{image_id}）。23_api_image.md の「6.」。

共通の確認の順番：
1. ログインしている（401）
2. プロジェクトのメンバーで、アーカイブされていない（404。管理者も同じ）
3. プロジェクトで画像生成が有効（403。無効にしたあとは、過去の生成も見られない）
4. 生成がこのプロジェクトの自分の生成で、削除されていない（404。ほかのユーザーの生成も 404）

生成は作業者（app/services/image_worker.py）が順に処理する。API は待ちに入れてすぐ返す。
"""

from collections.abc import Sequence
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.concurrency import run_in_threadpool

from app.api.deps import (
    ComfyUI,
    CurrentUser,
    DbSession,
    GeneratedImageId,
    ImageGenerationId,
    feature_project,
)
from app.api.errors import (
    GENERATED_IMAGE_NOT_FOUND_DETAIL,
    IMAGE_GENERATION_NOT_CANCELABLE_DETAIL,
    IMAGE_GENERATION_NOT_DELETABLE_DETAIL,
    IMAGE_GENERATION_NOT_FOUND_DETAIL,
    IMAGE_GENERATIONS_LIMIT_DETAIL,
    IMAGE_MODEL_NOT_ALLOWED_DETAIL,
    LORA_NOT_ALLOWED_DETAIL,
)
from app.api.file_responses import IMMUTABLE_FILE_CACHE_CONTROL
from app.db.session import SessionLocal
from app.models import ImageGeneration as ImageGenerationRow
from app.models import Project, ProjectImageModel, ProjectLora
from app.models.generation import GENERATION_STATUS_QUEUED
from app.schemas.image import (
    GeneratedImage,
    ImageGeneration,
    ImageGenerationCancelRequest,
    ImageGenerationCreateRequest,
    ImageGenerationLora,
)
from app.services import image_generations as generations_service
from app.services import image_models as image_models_service
from app.services.audit import AuditActor
from app.services.comfyui_jobs import cancel_in_comfyui
from app.services.generations import (
    ActiveGenerationsLimitError,
    GenerationNotCancelableError,
    GenerationNotDeletableError,
)

_COMMON_RESPONSES: dict[int | str, dict[str, str]] = {
    401: {"description": "ログインしていない"},
    403: {"description": "プロジェクトで画像生成が無効"},
    404: {"description": "プロジェクトがない・参加していない・アーカイブされている"},
}
# 生成の ID があるパスで、生成がないとき
_GENERATION_RESPONSES: dict[int | str, dict[str, str]] = {
    404: {"description": "プロジェクトまたは生成がない（ほかのユーザーの生成・削除した生成も）"}
}

router = APIRouter(
    prefix="/projects/{project_id}/image-generations", tags=["image"], responses=_COMMON_RESPONSES
)
images_router = APIRouter(
    prefix="/projects/{project_id}/generated-images", tags=["image"], responses=_COMMON_RESPONSES
)


# 画像生成が有効なプロジェクト（無効なら 403。deps.py の feature_project）
ImageProject = Annotated[Project, Depends(feature_project("image"))]


def _generation_not_found() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail=IMAGE_GENERATION_NOT_FOUND_DETAIL
    )


def get_my_generation(
    generation_id: ImageGenerationId, project: ImageProject, user: CurrentUser, db: DbSession
) -> ImageGenerationRow:
    """このプロジェクトの自分の生成で、削除していないものを返す。なければ 404。"""
    generation = generations_service.get_generation(db, project.id, user.id, generation_id)
    if generation is None:
        raise _generation_not_found()
    return generation


MyGeneration = Annotated[ImageGenerationRow, Depends(get_my_generation)]


def _to_response(
    generation: ImageGenerationRow,
    images: Sequence[tuple[int, int]],
    active_ids: Sequence[int],
) -> ImageGeneration:
    """生成の行から、生成の情報を作る。

    images は生成の画像の (ID, 順番)、active_ids は queued・running の生成の ID（小さい順）。
    """
    return ImageGeneration(
        id=generation.id,
        status=generation.status,
        queue_position=generations_service.queue_position(generation, active_ids),
        prompt=generation.prompt,
        negative_prompt=generation.negative_prompt,
        model=generation.model_name,
        loras=[ImageGenerationLora.model_validate(lora) for lora in generation.loras],
        width=generation.width,
        height=generation.height,
        sampler=generation.sampler,
        steps=generation.steps,
        cfg=float(generation.cfg),
        seed=generation.seed,
        batch_size=generation.batch_size,
        images=[GeneratedImage(id=image_id, index=index) for image_id, index in images],
        error_message=generation.error_message,
        created_at=generation.created_at,
        started_at=generation.started_at,
        finished_at=generation.finished_at,
    )


def _generation_response(db: DbSession, generation: ImageGenerationRow) -> ImageGeneration:
    """1件の生成の情報を作る（画像と待ちの順番を読む）。"""
    images = generations_service.list_image_ids(db, [generation.id]).get(generation.id, [])
    # 待ちの順番は queued のときだけ数える
    active_ids = (
        generations_service.active_generation_ids(db)
        if generation.status == GENERATION_STATUS_QUEUED
        else []
    )
    return _to_response(generation, images, active_ids)


@router.get("", response_model=list[ImageGeneration])
def list_image_generations(
    project: ImageProject, user: CurrentUser, db: DbSession
) -> list[ImageGeneration]:
    """自分の生成の一覧（新しい順。id の大きい順）。画像の中身は含めない。"""
    generations = generations_service.list_generations(db, project.id, user.id)
    images = generations_service.list_image_ids(db, [g.id for g in generations])
    active_ids = generations_service.active_generation_ids(db)
    return [_to_response(g, images.get(g.id, []), active_ids) for g in generations]


def _check_allowed(db: DbSession, project_id: int, body: ImageGenerationCreateRequest) -> None:
    """モデル・LoRA がプロジェクトで許可されているかを確かめる。違えば 400。"""
    if body.model not in image_models_service.allowed_names(db, ProjectImageModel, project_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=IMAGE_MODEL_NOT_ALLOWED_DETAIL
        )
    allowed_loras = set(image_models_service.allowed_names(db, ProjectLora, project_id))
    not_allowed = [lora.name for lora in body.loras if lora.name not in allowed_loras]
    if not_allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=LORA_NOT_ALLOWED_DETAIL + "、".join(not_allowed),
        )


@router.post(
    "",
    response_model=ImageGeneration,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {"description": "プロジェクトで許可していないモデル・LoRA"},
        409: {"description": "自分の待ち・生成中の生成が 3 件ある"},
    },
)
def create_image_generation(
    body: ImageGenerationCreateRequest, project: ImageProject, user: CurrentUser, db: DbSession
) -> ImageGeneration:
    """生成を作る（待ちに入れる）。生成は作業者が順に始める。

    確認の順番：共通の確認 → 422 → 400（許可） → 409（3 件）。
    """
    _check_allowed(db, project.id, body)
    params = generations_service.GenerationParams(
        prompt=body.prompt,
        negative_prompt=body.negative_prompt,
        model=body.model,
        loras=[
            generations_service.GenerationLora(name=lora.name, strength=lora.strength)
            for lora in body.loras
        ],
        width=body.width,
        height=body.height,
        sampler=body.sampler,
        steps=body.steps,
        cfg=body.cfg,
        seed=body.seed,
        batch_size=body.batch_size,
    )
    try:
        generation = generations_service.create_generation(db, project.id, user, params)
    except ActiveGenerationsLimitError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=IMAGE_GENERATIONS_LIMIT_DETAIL
        ) from None
    return _generation_response(db, generation)


@router.get("/{generation_id}", response_model=ImageGeneration, responses=_GENERATION_RESPONSES)
def get_image_generation(generation: MyGeneration, db: DbSession) -> ImageGeneration:
    """生成の情報。"""
    return _generation_response(db, generation)


def _cancel(
    project_id: int, actor: AuditActor, generation_id: int
) -> tuple[ImageGeneration, str | None]:
    """生成を取り消し、取り消したあとの生成の情報と ComfyUI に送る prompt_id を返す。

    新しい DB のセッションで実行する（スレッドで実行する）。
    """
    with SessionLocal() as db:
        canceled = generations_service.cancel_generation(db, project_id, actor, generation_id)
        if canceled is None:
            raise _generation_not_found()
        # 取り消した生成には、画像も待ちの順番もない
        return _to_response(canceled.generation, [], []), canceled.comfyui_prompt_id


@router.post(
    "/{generation_id}/cancel",
    response_model=ImageGeneration,
    responses={
        404: _GENERATION_RESPONSES[404],
        409: {"description": "待ち・生成中でない生成"},
    },
)
async def cancel_image_generation(
    body: ImageGenerationCancelRequest,
    project: ImageProject,
    user: CurrentUser,
    generation: MyGeneration,
    db: DbSession,
    comfyui: ComfyUI,
) -> ImageGeneration:
    """生成を取り消す（本文は {}）。

    running で ComfyUI に送ったあとなら、ComfyUI にも取り消しを送る。ComfyUI に接続できなくても、
    取り消しは成功にする（作業者は canceled に気づいて待つのをやめ、結果を保存しない）。
    """
    project_id, generation_id = project.id, generation.id
    actor = AuditActor.of(user)
    # ComfyUI を待つ間に DB の接続を持ち続けないよう、リクエストのセッションのトランザクションを
    # 終え、取り消しは新しいセッションで行う（08_backend_additions.md の「2.」）
    await run_in_threadpool(db.rollback)
    try:
        response, prompt_id = await run_in_threadpool(_cancel, project_id, actor, generation_id)
    except GenerationNotCancelableError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=IMAGE_GENERATION_NOT_CANCELABLE_DETAIL
        ) from None
    if prompt_id is not None:
        await cancel_in_comfyui(comfyui, generation_id, prompt_id)
    return response


@router.delete(
    "/{generation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses={
        404: _GENERATION_RESPONSES[404],
        409: {"description": "待ち・生成中の生成"},
    },
)
def delete_image_generation(
    project: ImageProject, user: CurrentUser, generation: MyGeneration, db: DbSession
) -> Response:
    """生成を削除する（削除した日時を入れるだけで、生成と画像のデータは残す）。"""
    try:
        deleted = generations_service.delete_generation(db, project.id, user, generation.id)
    except GenerationNotDeletableError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=IMAGE_GENERATION_NOT_DELETABLE_DETAIL
        ) from None
    if not deleted:
        raise _generation_not_found()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@images_router.get(
    "/{image_id}",
    response_class=Response,
    responses={
        200: {
            "description": "画像（PNG のバイト列）",
            "content": {"image/png": {"schema": {"type": "string", "format": "binary"}}},
        },
        404: {
            "description": "プロジェクトまたは画像がない"
            "（ほかのユーザーの画像・削除した生成の画像も）"
        },
    },
)
def get_generated_image(
    image_id: GeneratedImageId, project: ImageProject, user: CurrentUser, db: DbSession
) -> Response:
    """画像の取得（PNG）。画像は変わらないため、ブラウザに1日持たせる。"""
    data = generations_service.get_image_data(db, project.id, user.id, image_id)
    if data is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=GENERATED_IMAGE_NOT_FOUND_DETAIL
        )
    return Response(
        content=data,
        media_type="image/png",
        headers={"Cache-Control": IMMUTABLE_FILE_CACHE_CONTROL},
    )
