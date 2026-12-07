"""/api 配下のルーターをまとめる。"""

from fastapi import APIRouter

from app.api.routes import (
    admin_audit_logs,
    admin_image_libraries,
    admin_image_models,
    admin_knowledge_bases,
    admin_llm_models,
    admin_project_allowances,
    admin_projects,
    admin_usage,
    admin_users,
    auth,
    conversations,
    health,
    image_generations,
    image_search,
    model3d,
    projects,
    rag_conversations,
    sound,
    voice,
)

api_router = APIRouter(prefix="/api")
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(projects.router)
api_router.include_router(conversations.router)
api_router.include_router(rag_conversations.router)
api_router.include_router(image_generations.router)
api_router.include_router(image_generations.images_router)
api_router.include_router(image_search.router)
api_router.include_router(model3d.router)
api_router.include_router(sound.router)
api_router.include_router(voice.router)
api_router.include_router(admin_users.router)
api_router.include_router(admin_projects.router)
# プロジェクトで使えるものの API（同じ /admin/projects の下。08 の「12.」の①）
api_router.include_router(admin_project_allowances.router)
api_router.include_router(admin_llm_models.router)
# LLM のファイルからの取り込み（21_api_llm_chat.md の「9.」）
api_router.include_router(admin_llm_models.imports_router)
api_router.include_router(admin_image_models.image_models_router)
api_router.include_router(admin_image_models.loras_router)
api_router.include_router(admin_knowledge_bases.router)
api_router.include_router(admin_image_libraries.router)
api_router.include_router(admin_audit_logs.router)
api_router.include_router(admin_usage.router)
