"""LLM の管理の API（/api/admin/llm-models）。管理者だけが使える。"""

from fastapi.concurrency import run_in_threadpool

from app.api.deps import DbSession, Ollama, admin_router
from app.api.ollama import call_ollama_or_503
from app.schemas.admin_models import AdminLlmModel
from app.services import llm_models as llm_models_service

# ルーターのすべての API で、管理者かを確かめる（一般ユーザーは 403）
router = admin_router("/admin/llm-models")


@router.get(
    "",
    response_model=list[AdminLlmModel],
    responses={503: {"description": "Ollama に接続できない"}},
)
async def list_llm_models(db: DbSession, ollama: Ollama) -> list[AdminLlmModel]:
    """Ollama にある LLM の一覧（埋め込み専用のモデルを除く。名前の順）。"""
    models = await call_ollama_or_503(ollama.list_models, db)
    # DB は同期版のため、スレッドで実行する（08_backend_additions.md の「2.」）
    counts = await run_in_threadpool(llm_models_service.count_projects_by_model, db)
    return [
        AdminLlmModel(
            name=model.name,
            parameter_size=model.parameter_size,
            size=model.size,
            modified_at=model.modified_at,
            project_count=counts.get(model.name, 0),
        )
        for model in models
    ]
