"""プロジェクトの利用の API（/api/projects/...）。参加しているプロジェクトを使う。"""

from fastapi import APIRouter

from app.api.deps import DbSession, MyProject
from app.models import ProjectImageModel, ProjectLora
from app.schemas.project import ProjectResponse
from app.services import image_libraries as image_libraries_service
from app.services import image_models as image_models_service
from app.services import knowledge_bases as knowledge_bases_service
from app.services import llm_models as llm_models_service

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get(
    "/{project_id}",
    response_model=ProjectResponse,
    responses={
        401: {"description": "ログインしていない"},
        404: {"description": "プロジェクトがない、参加していない、またはアーカイブされている"},
    },
)
def get_project(project: MyProject, db: DbSession) -> ProjectResponse:
    """参加しているプロジェクトの情報を返す。

    参加していない・アーカイブされたプロジェクトは、存在を知らせないため 404。
    管理者も、参加していなければ 404（40_auth_permission.md の Q3）。
    """
    return ProjectResponse.from_project(
        project,
        llm_models_service.project_llm_model_names(db, project.id),
        knowledge_bases_service.list_available_knowledge_bases(db, project.id),
        image_models_service.allowed_names(db, ProjectImageModel, project.id),
        image_models_service.allowed_names(db, ProjectLora, project.id),
        image_libraries_service.list_available_image_libraries(db, project.id),
    )
