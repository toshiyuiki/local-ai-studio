"""効果音の API（/api/projects/{project_id}/sound-generations...）。27_api_sound.md の「5.」。

共通の確認の順番：
1. ログインしている（401）
2. プロジェクトのメンバーで、アーカイブされていない（404。管理者も同じ）
3. プロジェクトで効果音が有効（403。無効にしたあとは、過去の生成も見られない）
4. 生成がこのプロジェクトの自分の生成で、削除されていない（404。ほかのユーザーの生成も 404）

生成は作業者（app/services/sound_worker.py）が順に処理する。API は待ちに入れてすぐ返す。
"""

from collections.abc import Sequence
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.concurrency import run_in_threadpool

from app.api.deps import ComfyUI, CurrentUser, DbSession, SoundGenerationId, feature_project
from app.api.errors import (
    SOUND_AUDIO_NOT_FOUND_DETAIL,
    SOUND_GENERATION_NOT_CANCELABLE_DETAIL,
    SOUND_GENERATION_NOT_DELETABLE_DETAIL,
    SOUND_GENERATION_NOT_FOUND_DETAIL,
    SOUND_GENERATIONS_LIMIT_DETAIL,
)
from app.api.file_responses import IMMUTABLE_FILE_CACHE_CONTROL
from app.db.session import SessionLocal
from app.models import Project
from app.models import SoundGeneration as SoundGenerationRow
from app.models.generation import GENERATION_STATUS_QUEUED
from app.schemas.sound import (
    SoundGeneration,
    SoundGenerationCancelRequest,
    SoundGenerationCreateRequest,
)
from app.services import sound_generations as generations_service
from app.services.audit import AuditActor
from app.services.comfyui_jobs import cancel_in_comfyui
from app.services.generations import (
    ActiveGenerationsLimitError,
    GenerationNotCancelableError,
    GenerationNotDeletableError,
)
from app.services.sound_worker import SOUND_GENERATION_KIND

_COMMON_RESPONSES: dict[int | str, dict[str, str]] = {
    401: {"description": "ログインしていない"},
    403: {"description": "プロジェクトで効果音が無効"},
    404: {"description": "プロジェクトがない・参加していない・アーカイブされている"},
}
# 生成の ID があるパスで、生成がないとき
_GENERATION_RESPONSES: dict[int | str, dict[str, str]] = {
    404: {"description": "プロジェクトまたは生成がない（ほかのユーザーの生成・削除した生成も）"}
}

router = APIRouter(
    prefix="/projects/{project_id}/sound-generations", tags=["sound"], responses=_COMMON_RESPONSES
)


# 効果音が有効なプロジェクト（無効なら 403。deps.py の feature_project）
SoundProject = Annotated[Project, Depends(feature_project("sound"))]


def _generation_not_found() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail=SOUND_GENERATION_NOT_FOUND_DETAIL
    )


def get_my_generation(
    generation_id: SoundGenerationId, project: SoundProject, user: CurrentUser, db: DbSession
) -> SoundGenerationRow:
    """このプロジェクトの自分の生成で、削除していないものを返す。なければ 404。"""
    generation = generations_service.get_generation(db, project.id, user.id, generation_id)
    if generation is None:
        raise _generation_not_found()
    return generation


MyGeneration = Annotated[SoundGenerationRow, Depends(get_my_generation)]


def _to_response(generation: SoundGenerationRow, active_ids: Sequence[int]) -> SoundGeneration:
    """生成の行から、生成の情報を作る。active_ids は queued・running の生成の ID（小さい順）。"""
    return SoundGeneration(
        id=generation.id,
        status=generation.status,
        queue_position=generations_service.queue_position(generation, active_ids),
        prompt=generation.prompt,
        negative_prompt=generation.negative_prompt,
        seconds=generation.seconds,
        steps=generation.steps,
        seed=generation.seed,
        audio_size=generation.audio_size,
        error_message=generation.error_message,
        created_at=generation.created_at,
        started_at=generation.started_at,
        finished_at=generation.finished_at,
    )


def _generation_response(db: DbSession, generation: SoundGenerationRow) -> SoundGeneration:
    """1件の生成の情報を作る（待ちの順番は queued のときだけ数える）。"""
    active_ids = (
        generations_service.active_generation_ids(db)
        if generation.status == GENERATION_STATUS_QUEUED
        else []
    )
    return _to_response(generation, active_ids)


@router.get("", response_model=list[SoundGeneration])
def list_sound_generations(
    project: SoundProject, user: CurrentUser, db: DbSession
) -> list[SoundGeneration]:
    """自分の生成の一覧（新しい順。id の大きい順）。音の中身は含めない。"""
    generations = generations_service.list_generations(db, project.id, user.id)
    active_ids = generations_service.active_generation_ids(db)
    return [_to_response(g, active_ids) for g in generations]


@router.post(
    "",
    response_model=SoundGeneration,
    status_code=status.HTTP_201_CREATED,
    responses={409: {"description": "自分の待ち・生成中の効果音の生成が 3 件ある"}},
)
def create_sound_generation(
    body: SoundGenerationCreateRequest, project: SoundProject, user: CurrentUser, db: DbSession
) -> SoundGeneration:
    """生成を作る（待ちに入れる）。生成は作業者が順に始める。

    確認の順番：共通の確認 → 422 → 409（3 件）。
    """
    params = generations_service.SoundGenerationParams(
        prompt=body.prompt,
        negative_prompt=body.negative_prompt,
        seconds=body.seconds,
        steps=body.steps,
        seed=body.seed,
    )
    try:
        generation = generations_service.create_generation(db, project.id, user, params)
    except ActiveGenerationsLimitError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=SOUND_GENERATIONS_LIMIT_DETAIL
        ) from None
    return _generation_response(db, generation)


@router.get("/{generation_id}", response_model=SoundGeneration, responses=_GENERATION_RESPONSES)
def get_sound_generation(generation: MyGeneration, db: DbSession) -> SoundGeneration:
    """生成の情報。"""
    return _generation_response(db, generation)


def _cancel(
    project_id: int, actor: AuditActor, generation_id: int
) -> tuple[SoundGeneration, str | None]:
    """生成を取り消し、取り消したあとの生成の情報と ComfyUI に送る prompt_id を返す。

    新しい DB のセッションで実行する（スレッドで実行する）。
    """
    with SessionLocal() as db:
        canceled = generations_service.cancel_generation(db, project_id, actor, generation_id)
        if canceled is None:
            raise _generation_not_found()
        # 取り消した生成には、待ちの順番がない
        return _to_response(canceled.generation, []), canceled.comfyui_prompt_id


@router.post(
    "/{generation_id}/cancel",
    response_model=SoundGeneration,
    responses={
        404: _GENERATION_RESPONSES[404],
        409: {"description": "待ち・生成中でない生成"},
    },
)
async def cancel_sound_generation(
    body: SoundGenerationCancelRequest,
    project: SoundProject,
    user: CurrentUser,
    generation: MyGeneration,
    db: DbSession,
    comfyui: ComfyUI,
) -> SoundGeneration:
    """生成を取り消す（本文は {}）。

    running で ComfyUI に送ったあとなら、ComfyUI にも取り消しを送る。ComfyUI に接続できなくても、
    取り消しは成功にする（作業者は canceled に気づいて待つのをやめ、音を保存しない）。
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
            status_code=status.HTTP_409_CONFLICT, detail=SOUND_GENERATION_NOT_CANCELABLE_DETAIL
        ) from None
    if prompt_id is not None:
        await cancel_in_comfyui(comfyui, generation_id, prompt_id, SOUND_GENERATION_KIND.label)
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
def delete_sound_generation(
    project: SoundProject, user: CurrentUser, generation: MyGeneration, db: DbSession
) -> Response:
    """生成を削除する（削除した日時を入れるだけで、行と音は残す）。"""
    try:
        deleted = generations_service.delete_generation(db, project.id, user, generation.id)
    except GenerationNotDeletableError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=SOUND_GENERATION_NOT_DELETABLE_DETAIL
        ) from None
    if not deleted:
        raise _generation_not_found()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/{generation_id}/audio",
    response_class=Response,
    responses={
        200: {
            "description": "音（FLAC のバイト列）",
            "content": {"audio/flac": {"schema": {"type": "string", "format": "binary"}}},
        },
        404: {
            "description": "プロジェクト・生成・音がない"
            "（ほかのユーザーの生成・削除した生成・完了していない生成も）"
        },
    },
)
def get_sound_audio(
    generation: MyGeneration, project: SoundProject, user: CurrentUser, db: DbSession
) -> Response:
    """音の取得（FLAC）。音は変わらないため、ブラウザに持たせる。

    ファイル名は画面が付ける（Content-Disposition は付けない）。
    """
    data = generations_service.get_audio(db, project.id, user.id, generation.id)
    if data is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=SOUND_AUDIO_NOT_FOUND_DETAIL
        )
    return Response(
        content=data,
        media_type="audio/flac",
        headers={"Cache-Control": IMMUTABLE_FILE_CACHE_CONTROL},
    )
