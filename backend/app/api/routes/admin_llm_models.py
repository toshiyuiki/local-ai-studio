"""LLM の管理の API（/api/admin/llm-models、/api/admin/llm-imports）。管理者だけが使える。

ファイルからの取り込みと削除は 21_api_llm_chat.md の「9.」。
"""

from pathlib import Path

from fastapi import HTTPException, Response, status
from fastapi.concurrency import run_in_threadpool

from app.api.deps import CurrentAdmin, DbSession, Ollama, admin_router
from app.api.errors import (
    LLM_IMPORT_BUSY_DETAIL,
    LLM_IMPORT_FAILED_DETAIL,
    LLM_IMPORT_FILE_NOT_FOUND_DETAIL,
    LLM_IMPORT_FILE_READ_FAILED_DETAIL,
    LLM_MODEL_NAME_TAKEN_DETAIL,
    LLM_MODEL_NOT_FOUND_DETAIL,
    LLM_NOT_COMPLETION_DETAIL,
    OLLAMA_UNAVAILABLE_DETAIL,
)
from app.api.ollama import call_ollama_or_503
from app.core.config import get_settings
from app.schemas.admin_models import AdminLlmModel, LlmImportFile, LlmImportRequest
from app.services import llm_imports as llm_imports_service
from app.services import llm_models as llm_models_service
from app.services.ollama import (
    OllamaCreateError,
    OllamaDeleteNotFoundError,
    OllamaModel,
    OllamaUnavailableError,
)

# ルーターのすべての API で、管理者かを確かめる（一般ユーザーは 403）
router = admin_router("/admin/llm-models")
imports_router = admin_router("/admin/llm-imports")

_OLLAMA_UNAVAILABLE_RESPONSE = {503: {"description": "Ollama に接続できない"}}


def _import_dir() -> Path:
    """取り込む GGUF を置くフォルダ（LLM_IMPORT_DIR）。"""
    return Path(get_settings().llm_import_dir)


def _to_admin_model(model: OllamaModel, project_count: int) -> AdminLlmModel:
    return AdminLlmModel(
        name=model.name,
        parameter_size=model.parameter_size,
        size=model.size,
        modified_at=model.modified_at,
        project_count=project_count,
    )


@router.get("", response_model=list[AdminLlmModel], responses=_OLLAMA_UNAVAILABLE_RESPONSE)
async def list_llm_models(db: DbSession, ollama: Ollama) -> list[AdminLlmModel]:
    """Ollama にある LLM の一覧（埋め込み専用のモデルを除く。名前の順）。"""
    models = await call_ollama_or_503(ollama.list_models, db)
    # DB は同期版のため、スレッドで実行する（08_backend_additions.md の「2.」）
    counts = await run_in_threadpool(llm_models_service.count_projects_by_model, db)
    return [_to_admin_model(model, counts.get(model.name, 0)) for model in models]


@router.delete(
    # 名前に「/」を含むモデル（hf.co/...）もあるので、パスの残り全部を名前とする
    "/{name:path}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses={404: {"description": "LLM がない"}, **_OLLAMA_UNAVAILABLE_RESPONSE},
)
async def delete_llm_model(
    name: str, actor: CurrentAdmin, db: DbSession, ollama: Ollama
) -> Response:
    """LLM を Ollama から削除する。プロジェクトの許可と、会話・メッセージは残す。"""
    models = await call_ollama_or_503(ollama.list_models, db)
    if name not in {model.name for model in models}:
        # 埋め込み専用のモデルも LLM の一覧にないので、ここで 404 になる
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=LLM_MODEL_NOT_FOUND_DETAIL + name
        )
    counts = await run_in_threadpool(llm_models_service.count_projects_by_model, db)
    try:
        await call_ollama_or_503(lambda: ollama.delete_model(name), db)
    except OllamaDeleteNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=LLM_MODEL_NOT_FOUND_DETAIL + name
        ) from None
    await run_in_threadpool(
        llm_models_service.record_llm_delete, db, actor, name, counts.get(name, 0)
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@imports_router.get("", response_model=list[LlmImportFile])
async def list_llm_import_files() -> list[LlmImportFile]:
    """取り込みのフォルダにある、取り込める GGUF の一覧（ファイル名の順）。Ollama は呼ばない。"""
    files = await run_in_threadpool(llm_imports_service.list_import_files, _import_dir())
    return [
        LlmImportFile(file_name=file.file_name, size=file.size, modified_at=file.modified_at)
        for file in files
    ]


@imports_router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=AdminLlmModel,
    responses={
        400: {"description": "ファイルを読めない・Ollama が取り込めない・LLM として使えない"},
        404: {"description": "ファイルがない"},
        409: {"description": "ほかの取り込みの途中・同じ名前のモデルがある"},
        **_OLLAMA_UNAVAILABLE_RESPONSE,
    },
)
async def import_llm_file(
    body: LlmImportRequest, actor: CurrentAdmin, db: DbSession, ollama: Ollama
) -> AdminLlmModel:
    """取り込みのフォルダのファイルを Ollama に取り込み、できた LLM を返す。"""
    # Ollama を待つ間（大きいファイルでは数分）、DB のトランザクションを途中のまま持ち続けない
    await run_in_threadpool(db.rollback)
    try:
        model, file = await llm_imports_service.import_llm_file(
            ollama, _import_dir(), body.file_name, body.model_name
        )
    except llm_imports_service.ImportBusyError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=LLM_IMPORT_BUSY_DETAIL
        ) from None
    except llm_imports_service.ImportFileNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=LLM_IMPORT_FILE_NOT_FOUND_DETAIL + body.file_name,
        ) from None
    except llm_imports_service.ModelNameTakenError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=LLM_MODEL_NAME_TAKEN_DETAIL + body.model_name,
        ) from None
    except llm_imports_service.ImportFileReadError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=LLM_IMPORT_FILE_READ_FAILED_DETAIL + body.file_name,
        ) from None
    except llm_imports_service.NotLlmModelError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=LLM_NOT_COMPLETION_DETAIL
        ) from None
    except OllamaCreateError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=LLM_IMPORT_FAILED_DETAIL + error.message
        ) from None
    except OllamaUnavailableError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=OLLAMA_UNAVAILABLE_DETAIL
        ) from None
    await run_in_threadpool(
        llm_models_service.record_llm_import, db, actor, model.name, file.file_name, file.size
    )
    return _to_admin_model(model, 0)
