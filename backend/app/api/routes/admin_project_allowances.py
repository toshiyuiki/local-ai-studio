"""プロジェクトで使えるもの（LLM・ナレッジ・画像生成モデル・LoRA・画像ライブラリ）の管理の API。

パスは /api/admin/projects/{project_id}/...。管理者だけが使える。
プロジェクトとメンバーの API（admin_projects.py）から分けた
（08_backend_additions.md の「12.」の①）。
"""

from collections.abc import Awaitable, Callable, Sequence
from typing import Any

from fastapi import HTTPException, status
from fastapi.concurrency import run_in_threadpool

from app.api.comfyui import call_comfyui_or_503, list_image_checkpoints
from app.api.deps import ComfyUI, CurrentAdmin, DbSession, Ollama, ProjectId, admin_router
from app.api.errors import (
    IMAGE_ALLOWANCES_CONCURRENT_CHANGE_DETAIL,
    IMAGE_LIBRARIES_ARCHIVED_DETAIL,
    IMAGE_LIBRARIES_CONCURRENT_CHANGE_DETAIL,
    IMAGE_LIBRARIES_NOT_FOUND_DETAIL,
    IMAGE_MODELS_NOT_IN_COMFYUI_DETAIL,
    KNOWLEDGE_BASES_ARCHIVED_DETAIL,
    KNOWLEDGE_BASES_CONCURRENT_CHANGE_DETAIL,
    KNOWLEDGE_BASES_NOT_FOUND_DETAIL,
    LLM_MODELS_CONCURRENT_CHANGE_DETAIL,
    LLM_MODELS_NOT_IN_OLLAMA_DETAIL,
    LORAS_NOT_IN_COMFYUI_DETAIL,
)
from app.api.ollama import call_ollama_or_503
from app.api.routes.admin_projects import get_project_or_404
from app.models import ProjectImageModel as ProjectImageModelRow
from app.models import ProjectLlmModel as ProjectLlmModelRow
from app.models import ProjectLora as ProjectLoraRow
from app.models import User
from app.schemas.admin_image_libraries import ProjectImageLibrariesUpdate, ProjectImageLibrary
from app.schemas.admin_knowledge import ProjectKnowledgeBase, ProjectKnowledgeBasesUpdateRequest
from app.schemas.admin_models import (
    ProjectImageModel,
    ProjectImageModelsUpdateRequest,
    ProjectLlmModel,
    ProjectLlmModelsUpdateRequest,
    ProjectLora,
    ProjectLorasUpdateRequest,
)
from app.services import image_libraries as image_libraries_service
from app.services import image_models as image_models_service
from app.services import knowledge_bases as knowledge_bases_service
from app.services import llm_models as llm_models_service

# ルーターのすべての API で、管理者かを確かめる（一般ユーザーは 403）
router = admin_router("/admin/projects")


# ---- 利用できる LLM（21_api_llm_chat.md の「3.」） ----


def _to_project_llm_models(rows: Sequence[ProjectLlmModelRow]) -> list[ProjectLlmModel]:
    return [ProjectLlmModel(name=row.model_name, created_at=row.created_at) for row in rows]


@router.get(
    "/{project_id}/llm-models",
    response_model=list[ProjectLlmModel],
    responses={404: {"description": "プロジェクトがない"}},
)
def list_project_llm_models(project_id: ProjectId, db: DbSession) -> list[ProjectLlmModel]:
    """プロジェクトで許可している LLM（名前の順）。Ollama は呼ばない。"""
    project = get_project_or_404(db, project_id)
    return _to_project_llm_models(llm_models_service.list_project_llm_models(db, project.id))


@router.put(
    "/{project_id}/llm-models",
    response_model=list[ProjectLlmModel],
    responses={
        400: {"description": "Ollama にないモデルを新しく許可しようとした"},
        404: {"description": "プロジェクトがない"},
        409: {"description": "同時に来たほかの設定と重なった"},
        503: {"description": "新しく許可するモデルを確かめるときに、Ollama に接続できない"},
    },
)
async def update_project_llm_models(
    project_id: ProjectId,
    body: ProjectLlmModelsUpdateRequest,
    actor: CurrentAdmin,
    db: DbSession,
    ollama: Ollama,
) -> list[ProjectLlmModel]:
    """プロジェクトで許可する LLM を、送った一覧でまとめて置き換える。

    新しく許可するモデルだけ、Ollama にあるかを確かめる。許可を外す・今の許可を残すだけなら
    Ollama を呼ばない（Ollama から消えたモデルの許可も残せる）。
    DB は同期版のため、スレッドで実行する（08_backend_additions.md の「2.」）。
    """
    await run_in_threadpool(get_project_or_404, db, project_id)
    names = list(dict.fromkeys(body.names))  # 重なった名前を1つにまとめる
    current = await run_in_threadpool(llm_models_service.project_llm_model_names, db, project_id)
    added = set(names) - set(current)
    # Ollama にあると確かめたモデルの名前（Ollama を呼ばなければ空）
    verified: set[str] = set()
    if added:
        verified = {model.name for model in await call_ollama_or_503(ollama.list_models, db)}
        missing = sorted(added - verified)
        if missing:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=LLM_MODELS_NOT_IN_OLLAMA_DETAIL + "、".join(missing),
            )
    try:
        rows = await run_in_threadpool(
            llm_models_service.replace_project_llm_models, db, actor, project_id, names, verified
        )
    except llm_models_service.ConcurrentChangeError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=LLM_MODELS_CONCURRENT_CHANGE_DETAIL
        ) from None
    return _to_project_llm_models(rows)


# ---- 割り当てたナレッジ（22_api_rag.md の「3.」） ----


def _to_project_knowledge_bases(
    items: Sequence[knowledge_bases_service.AssignedKnowledgeBase],
) -> list[ProjectKnowledgeBase]:
    return [
        ProjectKnowledgeBase(
            id=item.knowledge_base.id,
            name=item.knowledge_base.name,
            is_archived=item.knowledge_base.is_archived,
            created_at=item.assigned_at,
        )
        for item in items
    ]


@router.get(
    "/{project_id}/knowledge-bases",
    response_model=list[ProjectKnowledgeBase],
    responses={404: {"description": "プロジェクトがない"}},
)
def list_project_knowledge_bases(
    project_id: ProjectId, db: DbSession
) -> list[ProjectKnowledgeBase]:
    """プロジェクトに割り当てたナレッジ（アーカイブしたものも含む。名前の順）。"""
    project = get_project_or_404(db, project_id)
    return _to_project_knowledge_bases(
        knowledge_bases_service.list_project_knowledge_bases(db, project.id)
    )


@router.put(
    "/{project_id}/knowledge-bases",
    response_model=list[ProjectKnowledgeBase],
    responses={
        400: {"description": "存在しないナレッジ、またはアーカイブしたナレッジを新しく割り当てた"},
        404: {"description": "プロジェクトがない"},
        409: {"description": "同時に来たほかの設定と重なった"},
    },
)
def update_project_knowledge_bases(
    project_id: ProjectId,
    body: ProjectKnowledgeBasesUpdateRequest,
    actor: CurrentAdmin,
    db: DbSession,
) -> list[ProjectKnowledgeBase]:
    """プロジェクトに割り当てるナレッジを、送った一覧でまとめて置き換える。

    アーカイブしたプロジェクトでも使える。プロジェクトの updated_at は変えない。
    """
    get_project_or_404(db, project_id)
    try:
        items = knowledge_bases_service.replace_project_knowledge_bases(
            db, actor, project_id, body.knowledge_base_ids
        )
    except knowledge_bases_service.KnowledgeBasesNotFoundError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=KNOWLEDGE_BASES_NOT_FOUND_DETAIL + "、".join(str(i) for i in error.ids),
        ) from None
    except knowledge_bases_service.ArchivedKnowledgeBasesError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=KNOWLEDGE_BASES_ARCHIVED_DETAIL + "、".join(error.names),
        ) from None
    except knowledge_bases_service.ConcurrentChangeError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=KNOWLEDGE_BASES_CONCURRENT_CHANGE_DETAIL
        ) from None
    return _to_project_knowledge_bases(items)


# ---- 利用できる画像生成モデル・LoRA（23_api_image.md の「3.」） ----


def _to_project_image_models(
    rows: Sequence[image_models_service.AllowanceRow],
) -> list[ProjectImageModel]:
    return [ProjectImageModel(name=row.name, created_at=row.created_at) for row in rows]


def _to_project_loras(rows: Sequence[image_models_service.AllowanceRow]) -> list[ProjectLora]:
    return [ProjectLora(name=row.name, created_at=row.created_at) for row in rows]


async def _replace_allowed(
    db: DbSession,
    actor: User,
    project_id: int,
    names: Sequence[str],
    table: image_models_service.AllowanceTable,
    list_in_comfyui: Callable[[], Awaitable[list[str]]],
    not_in_comfyui_detail: str,
) -> Sequence[image_models_service.AllowanceRow]:
    """プロジェクトで許可する画像生成モデル・LoRA を、送った一覧でまとめて置き換える。

    決まりは LLM の許可と同じ（update_project_llm_models）。新しく許可するものだけ、
    ComfyUI にあるかを確かめる（list_in_comfyui）。外す・残すだけなら ComfyUI を呼ばない。
    """
    await run_in_threadpool(get_project_or_404, db, project_id)
    unique_names = list(dict.fromkeys(names))  # 重なった名前を1つにまとめる
    current = await run_in_threadpool(image_models_service.allowed_names, db, table, project_id)
    added = set(unique_names) - set(current)
    # ComfyUI にあると確かめた名前（ComfyUI を呼ばなければ空）
    verified: set[str] = set()
    if added:
        verified = set(await call_comfyui_or_503(list_in_comfyui, db))
        missing = sorted(added - verified)
        if missing:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=not_in_comfyui_detail + "、".join(missing),
            )
    try:
        return await run_in_threadpool(
            image_models_service.replace_allowed,
            db,
            actor,
            table,
            project_id,
            unique_names,
            verified,
        )
    except image_models_service.ConcurrentChangeError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=IMAGE_ALLOWANCES_CONCURRENT_CHANGE_DETAIL
        ) from None


_UPDATE_ALLOWED_RESPONSES: dict[int | str, dict[str, Any]] = {
    400: {"description": "ComfyUI にないものを新しく許可しようとした"},
    404: {"description": "プロジェクトがない"},
    409: {"description": "同時に来たほかの設定と重なった"},
    503: {"description": "新しく許可するものを確かめるときに、ComfyUI に接続できない"},
}


@router.get(
    "/{project_id}/image-models",
    response_model=list[ProjectImageModel],
    responses={404: {"description": "プロジェクトがない"}},
)
def list_project_image_models(project_id: ProjectId, db: DbSession) -> list[ProjectImageModel]:
    """プロジェクトで許可している画像生成モデル（名前の順）。ComfyUI は呼ばない。"""
    project = get_project_or_404(db, project_id)
    rows = image_models_service.list_allowed(db, ProjectImageModelRow, project.id)
    return _to_project_image_models(rows)


@router.put(
    "/{project_id}/image-models",
    response_model=list[ProjectImageModel],
    responses=_UPDATE_ALLOWED_RESPONSES,
)
async def update_project_image_models(
    project_id: ProjectId,
    body: ProjectImageModelsUpdateRequest,
    actor: CurrentAdmin,
    db: DbSession,
    comfyui: ComfyUI,
) -> list[ProjectImageModel]:
    """プロジェクトで許可する画像生成モデルを、送った一覧でまとめて置き換える。"""
    rows = await _replace_allowed(
        db,
        actor,
        project_id,
        body.names,
        ProjectImageModelRow,
        # 効果音のモデルは除く（ComfyUI にないものと同じ 400 にする。27_api_sound.md の「2.」）
        lambda: list_image_checkpoints(comfyui),
        IMAGE_MODELS_NOT_IN_COMFYUI_DETAIL,
    )
    return _to_project_image_models(rows)


@router.get(
    "/{project_id}/loras",
    response_model=list[ProjectLora],
    responses={404: {"description": "プロジェクトがない"}},
)
def list_project_loras(project_id: ProjectId, db: DbSession) -> list[ProjectLora]:
    """プロジェクトで許可している LoRA（名前の順）。ComfyUI は呼ばない。"""
    project = get_project_or_404(db, project_id)
    rows = image_models_service.list_allowed(db, ProjectLoraRow, project.id)
    return _to_project_loras(rows)


@router.put(
    "/{project_id}/loras",
    response_model=list[ProjectLora],
    responses=_UPDATE_ALLOWED_RESPONSES,
)
async def update_project_loras(
    project_id: ProjectId,
    body: ProjectLorasUpdateRequest,
    actor: CurrentAdmin,
    db: DbSession,
    comfyui: ComfyUI,
) -> list[ProjectLora]:
    """プロジェクトで許可する LoRA を、送った一覧でまとめて置き換える。"""
    rows = await _replace_allowed(
        db,
        actor,
        project_id,
        body.names,
        ProjectLoraRow,
        comfyui.list_loras,
        LORAS_NOT_IN_COMFYUI_DETAIL,
    )
    return _to_project_loras(rows)


# ---- 割り当てた画像ライブラリ（25_api_image_search.md の「3.」） ----


def _to_project_image_libraries(
    items: Sequence[image_libraries_service.AssignedImageLibrary],
) -> list[ProjectImageLibrary]:
    return [
        ProjectImageLibrary(
            id=item.library.id,
            name=item.library.name,
            is_archived=item.library.is_archived,
            created_at=item.assigned_at,
        )
        for item in items
    ]


@router.get(
    "/{project_id}/image-libraries",
    response_model=list[ProjectImageLibrary],
    responses={404: {"description": "プロジェクトがない"}},
)
def list_project_image_libraries(project_id: ProjectId, db: DbSession) -> list[ProjectImageLibrary]:
    """プロジェクトに割り当てた画像ライブラリ（アーカイブしたものも含む。名前の順）。"""
    project = get_project_or_404(db, project_id)
    return _to_project_image_libraries(
        image_libraries_service.list_project_image_libraries(db, project.id)
    )


@router.put(
    "/{project_id}/image-libraries",
    response_model=list[ProjectImageLibrary],
    responses={
        400: {
            "description": "存在しない画像ライブラリ、またはアーカイブした画像ライブラリを"
            "新しく割り当てた"
        },
        404: {"description": "プロジェクトがない"},
        409: {"description": "同時に来たほかの設定と重なった"},
    },
)
def update_project_image_libraries(
    project_id: ProjectId,
    body: ProjectImageLibrariesUpdate,
    actor: CurrentAdmin,
    db: DbSession,
) -> list[ProjectImageLibrary]:
    """プロジェクトに割り当てる画像ライブラリを、送った一覧でまとめて置き換える。

    アーカイブしたプロジェクトでも使える。プロジェクトの updated_at は変えない。
    """
    get_project_or_404(db, project_id)
    try:
        items = image_libraries_service.replace_project_image_libraries(
            db, actor, project_id, body.library_ids
        )
    except image_libraries_service.ImageLibrariesNotFoundError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=IMAGE_LIBRARIES_NOT_FOUND_DETAIL + "、".join(str(i) for i in error.ids),
        ) from None
    except image_libraries_service.ArchivedImageLibrariesError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=IMAGE_LIBRARIES_ARCHIVED_DETAIL + "、".join(error.names),
        ) from None
    except image_libraries_service.ConcurrentChangeError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=IMAGE_LIBRARIES_CONCURRENT_CHANGE_DETAIL
        ) from None
    return _to_project_image_libraries(items)
