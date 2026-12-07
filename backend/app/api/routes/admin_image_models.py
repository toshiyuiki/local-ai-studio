"""画像生成モデル・LoRA の管理の API（/api/admin/image-models、/api/admin/loras）。

管理者だけが使える（23_api_image.md の「3.」）。
"""

from fastapi.concurrency import run_in_threadpool

from app.api.comfyui import call_comfyui_or_503, list_image_checkpoints
from app.api.deps import ComfyUI, DbSession, admin_router
from app.models import ProjectImageModel, ProjectLora
from app.schemas.admin_models import AdminImageModel, AdminLora
from app.services import image_models as image_models_service

# ルーターのすべての API で、管理者かを確かめる（一般ユーザーは 403）
image_models_router = admin_router("/admin/image-models")
loras_router = admin_router("/admin/loras")


@image_models_router.get(
    "",
    response_model=list[AdminImageModel],
    responses={503: {"description": "ComfyUI に接続できない"}},
)
async def list_image_models(db: DbSession, comfyui: ComfyUI) -> list[AdminImageModel]:
    """ComfyUI にある画像生成モデル（チェックポイント）の一覧（名前の順。効果音のモデルを除く）。"""
    names = await call_comfyui_or_503(lambda: list_image_checkpoints(comfyui), db)
    # DB は同期版のため、スレッドで実行する（08_backend_additions.md の「2.」）
    counts = await run_in_threadpool(
        image_models_service.count_projects_by_name, db, ProjectImageModel
    )
    return [AdminImageModel(name=name, project_count=counts.get(name, 0)) for name in names]


@loras_router.get(
    "",
    response_model=list[AdminLora],
    responses={503: {"description": "ComfyUI に接続できない"}},
)
async def list_loras(db: DbSession, comfyui: ComfyUI) -> list[AdminLora]:
    """ComfyUI にある LoRA の一覧（名前の順）。"""
    names = await call_comfyui_or_503(comfyui.list_loras, db)
    counts = await run_in_threadpool(image_models_service.count_projects_by_name, db, ProjectLora)
    return [AdminLora(name=name, project_count=counts.get(name, 0)) for name in names]
