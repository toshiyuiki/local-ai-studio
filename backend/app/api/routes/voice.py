"""ボイスの API（/api/projects/{project_id}/voices・voice-generations...）。

28_api_voice.md の「5.」。

共通の確認の順番：
1. ログインしている（401）
2. プロジェクトのメンバーで、アーカイブされていない（404。管理者も同じ）
3. プロジェクトでボイスが有効（403。無効にしたあとは、過去の生成も見られない）
4. 生成がこのプロジェクトの自分の生成で、削除されていない（404。ほかのユーザーの生成も 404）

生成は作業者（app/services/voice_worker.py）が順に処理する。API は待ちに入れてすぐ返す。
"""

import logging
from collections.abc import Sequence
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.concurrency import run_in_threadpool

from app.api.deps import CurrentUser, DbSession, Voice, VoiceGenerationId, feature_project
from app.api.errors import (
    VOICE_AUDIO_NOT_FOUND_DETAIL,
    VOICE_GENERATION_NOT_CANCELABLE_DETAIL,
    VOICE_GENERATION_NOT_DELETABLE_DETAIL,
    VOICE_GENERATION_NOT_FOUND_DETAIL,
    VOICE_GENERATIONS_LIMIT_DETAIL,
    VOICE_NOT_FOUND_DETAIL,
    VOICE_STYLE_NOT_FOUND_DETAIL,
    VOICE_UNAVAILABLE_DETAIL,
)
from app.api.file_responses import IMMUTABLE_FILE_CACHE_CONTROL
from app.db.session import SessionLocal
from app.models import Project
from app.models import VoiceGeneration as VoiceGenerationRow
from app.models.generation import GENERATION_STATUS_QUEUED
from app.schemas.voice import (
    VoiceGeneration,
    VoiceGenerationCancelRequest,
    VoiceGenerationCreateRequest,
    VoiceInfo,
)
from app.services import voice_generations as generations_service
from app.services.audit import AuditActor
from app.services.generations import (
    ActiveGenerationsLimitError,
    GenerationNotCancelableError,
    GenerationNotDeletableError,
)
from app.services.voice_client import (
    VoiceClient,
    VoiceEntry,
    VoiceServiceError,
    VoiceUnavailableError,
)

logger = logging.getLogger(__name__)

_COMMON_RESPONSES: dict[int | str, dict[str, str]] = {
    401: {"description": "ログインしていない"},
    403: {"description": "プロジェクトでボイスが無効"},
    404: {"description": "プロジェクトがない・参加していない・アーカイブされている"},
}
# 生成の ID があるパスで、生成がないとき
_GENERATION_RESPONSES: dict[int | str, dict[str, str]] = {
    404: {"description": "プロジェクトまたは生成がない（ほかのユーザーの生成・削除した生成も）"}
}
_UNAVAILABLE_RESPONSE = {"description": "voice に接続できない・想定しない応答"}

router = APIRouter(prefix="/projects/{project_id}", tags=["voice"], responses=_COMMON_RESPONSES)

# ボイスが有効なプロジェクト（無効なら 403。deps.py の feature_project）
VoiceProject = Annotated[Project, Depends(feature_project("voice"))]


def _generation_not_found() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail=VOICE_GENERATION_NOT_FOUND_DETAIL
    )


def get_my_generation(
    generation_id: VoiceGenerationId, project: VoiceProject, user: CurrentUser, db: DbSession
) -> VoiceGenerationRow:
    """このプロジェクトの自分の生成で、削除していないものを返す。なければ 404。"""
    generation = generations_service.get_generation(db, project.id, user.id, generation_id)
    if generation is None:
        raise _generation_not_found()
    return generation


MyGeneration = Annotated[VoiceGenerationRow, Depends(get_my_generation)]


def _to_response(generation: VoiceGenerationRow, active_ids: Sequence[int]) -> VoiceGeneration:
    """生成の行から、生成の情報を作る。active_ids は queued・running の生成の ID（小さい順）。"""
    return VoiceGeneration(
        id=generation.id,
        status=generation.status,
        queue_position=generations_service.queue_position(generation, active_ids),
        text=generation.text,
        voice=generation.voice,
        style=generation.style,
        speed=generation.speed,
        style_weight=generation.style_weight,
        pitch=generation.pitch,
        audio_size=generation.audio_size,
        audio_seconds=generation.audio_seconds,
        error_message=generation.error_message,
        created_at=generation.created_at,
        started_at=generation.started_at,
        finished_at=generation.finished_at,
    )


def _generation_response(db: DbSession, generation: VoiceGenerationRow) -> VoiceGeneration:
    """1件の生成の情報を作る（待ちの順番は queued のときだけ数える）。"""
    active_ids = (
        generations_service.active_generation_ids(db)
        if generation.status == GENERATION_STATUS_QUEUED
        else []
    )
    return _to_response(generation, active_ids)


async def _list_voices_or_503(voice: VoiceClient, db: DbSession) -> list[VoiceEntry]:
    """voice の声の一覧を返す。接続できない・想定しない応答は 503。

    voice を待つ間に DB の接続をトランザクションの途中のまま持ち続けないよう、
    呼ぶ前にトランザクションを終える（04_backend_base.md の「10.」）。
    """
    await run_in_threadpool(db.rollback)
    try:
        return await voice.list_voices()
    except VoiceUnavailableError:
        pass
    except VoiceServiceError:
        logger.exception("voice から想定しない応答が返りました")
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=VOICE_UNAVAILABLE_DETAIL
    )


@router.get("/voices", response_model=list[VoiceInfo], responses={503: _UNAVAILABLE_RESPONSE})
async def list_voices(project: VoiceProject, voice: Voice, db: DbSession) -> list[VoiceInfo]:
    """使える声の一覧（voice の GET /voices をそのまま返す）。"""
    voices = await _list_voices_or_503(voice, db)
    return [VoiceInfo(name=entry.name, styles=entry.styles) for entry in voices]


@router.get("/voice-generations", response_model=list[VoiceGeneration])
def list_voice_generations(
    project: VoiceProject, user: CurrentUser, db: DbSession
) -> list[VoiceGeneration]:
    """自分の生成の一覧（新しい順。id の大きい順）。音の中身は含めない。"""
    generations = generations_service.list_generations(db, project.id, user.id)
    active_ids = generations_service.active_generation_ids(db)
    return [_to_response(g, active_ids) for g in generations]


def _create(
    project_id: int, actor: AuditActor, params: generations_service.VoiceGenerationParams
) -> VoiceGeneration:
    """生成を作り、生成の情報を返す。新しい DB のセッションで実行する（スレッドで実行する）。"""
    with SessionLocal() as db:
        generation = generations_service.create_generation(db, project_id, actor, params)
        return _generation_response(db, generation)


@router.post(
    "/voice-generations",
    response_model=VoiceGeneration,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {"description": "声・スタイルが voice にない"},
        409: {"description": "自分の待ち・生成中のボイスの生成が 3 件ある"},
        503: _UNAVAILABLE_RESPONSE,
    },
)
async def create_voice_generation(
    body: VoiceGenerationCreateRequest,
    project: VoiceProject,
    user: CurrentUser,
    db: DbSession,
    voice: Voice,
) -> VoiceGeneration:
    """生成を作る（待ちに入れる）。生成は作業者が順に始める。

    確認の順番：共通の確認 → 422 → 声・スタイルの確認（400・503。ユーザーの行をロックする前） →
    409（3 件）。
    """
    project_id = project.id
    actor = AuditActor.of(user)
    voices = await _list_voices_or_503(voice, db)
    entry = next((v for v in voices if v.name == body.voice), None)
    if entry is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=VOICE_NOT_FOUND_DETAIL.format(voice=body.voice),
        )
    if body.style not in entry.styles:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=VOICE_STYLE_NOT_FOUND_DETAIL.format(voice=body.voice, style=body.style),
        )
    params = generations_service.VoiceGenerationParams(
        text=body.text,
        voice=body.voice,
        style=body.style,
        speed=body.speed,
        style_weight=body.style_weight,
        pitch=body.pitch,
    )
    try:
        return await run_in_threadpool(_create, project_id, actor, params)
    except ActiveGenerationsLimitError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=VOICE_GENERATIONS_LIMIT_DETAIL
        ) from None


@router.get(
    "/voice-generations/{generation_id}",
    response_model=VoiceGeneration,
    responses=_GENERATION_RESPONSES,
)
def get_voice_generation(generation: MyGeneration, db: DbSession) -> VoiceGeneration:
    """生成の情報。"""
    return _generation_response(db, generation)


@router.post(
    "/voice-generations/{generation_id}/cancel",
    response_model=VoiceGeneration,
    responses={
        404: _GENERATION_RESPONSES[404],
        409: {"description": "待ち・生成中でない生成"},
    },
)
def cancel_voice_generation(
    body: VoiceGenerationCancelRequest,
    project: VoiceProject,
    user: CurrentUser,
    generation: MyGeneration,
    db: DbSession,
) -> VoiceGeneration:
    """生成を取り消す（本文は {}）。

    running でも voice には何も送らない（voice には途中で止める API がない。作業者が結果を捨てる）。
    """
    try:
        canceled = generations_service.cancel_generation(db, project.id, user, generation.id)
    except GenerationNotCancelableError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=VOICE_GENERATION_NOT_CANCELABLE_DETAIL
        ) from None
    if canceled is None:
        raise _generation_not_found()
    # 取り消した生成には、待ちの順番がない
    return _to_response(canceled, [])


@router.delete(
    "/voice-generations/{generation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses={
        404: _GENERATION_RESPONSES[404],
        409: {"description": "待ち・生成中の生成"},
    },
)
def delete_voice_generation(
    project: VoiceProject, user: CurrentUser, generation: MyGeneration, db: DbSession
) -> Response:
    """生成を削除する（削除した日時を入れるだけで、行と音は残す）。"""
    try:
        deleted = generations_service.delete_generation(db, project.id, user, generation.id)
    except GenerationNotDeletableError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=VOICE_GENERATION_NOT_DELETABLE_DETAIL
        ) from None
    if not deleted:
        raise _generation_not_found()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/voice-generations/{generation_id}/audio",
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
def get_voice_audio(
    generation: MyGeneration, project: VoiceProject, user: CurrentUser, db: DbSession
) -> Response:
    """音の取得（FLAC）。音は変わらないため、ブラウザに持たせる。

    ファイル名は画面が付ける（Content-Disposition は付けない）。
    """
    data = generations_service.get_audio(db, project.id, user.id, generation.id)
    if data is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=VOICE_AUDIO_NOT_FOUND_DETAIL
        )
    return Response(
        content=data,
        media_type="audio/flac",
        headers={"Cache-Control": IMMUTABLE_FILE_CACHE_CONTROL},
    )
