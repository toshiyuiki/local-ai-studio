"""プロジェクトとメンバーの管理の API（/api/admin/projects...）。管理者だけが使える。"""

from collections.abc import Awaitable, Callable, Sequence
from typing import Any

from fastapi import HTTPException, Response, status
from fastapi.concurrency import run_in_threadpool

from app.api.comfyui import call_comfyui_or_503
from app.api.deps import (
    ComfyUI,
    CurrentAdmin,
    DbSession,
    Ollama,
    ProjectId,
    UserId,
    admin_router,
)
from app.api.errors import (
    ALREADY_MEMBER_DETAIL,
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
    MEMBER_NOT_FOUND_DETAIL,
    PROJECT_NAME_TAKEN_DETAIL,
    PROJECT_NOT_FOUND_DETAIL,
    USER_NOT_FOUND_DETAIL,
)
from app.api.ollama import list_ollama_models_or_503
from app.models import Project, User
from app.models import ProjectImageModel as ProjectImageModelRow
from app.models import ProjectLlmModel as ProjectLlmModelRow
from app.models import ProjectLora as ProjectLoraRow
from app.schemas.admin import (
    AdminProject,
    AdminProjectCreateRequest,
    AdminProjectUpdateRequest,
    ProjectImageLibrariesUpdate,
    ProjectImageLibrary,
    ProjectImageModel,
    ProjectImageModelsUpdateRequest,
    ProjectKnowledgeBase,
    ProjectKnowledgeBasesUpdateRequest,
    ProjectLlmModel,
    ProjectLlmModelsUpdateRequest,
    ProjectLora,
    ProjectLorasUpdateRequest,
    ProjectMember,
    ProjectMemberAddRequest,
)
from app.schemas.project import ProjectFeatures
from app.services import admin_projects as admin_projects_service
from app.services import image_libraries as image_libraries_service
from app.services import image_models as image_models_service
from app.services import knowledge_bases as knowledge_bases_service
from app.services import llm_models as llm_models_service

# ルーターのすべての API で、管理者かを確かめる（一般ユーザーは 403）
router = admin_router("/admin/projects")


def _to_admin_project(item: admin_projects_service.ProjectWithCount) -> AdminProject:
    project = item.project
    return AdminProject(
        id=project.id,
        name=project.name,
        description=project.description,
        features=ProjectFeatures.from_project(project),
        is_archived=project.is_archived,
        member_count=item.member_count,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


def _to_member(member: admin_projects_service.Member) -> ProjectMember:
    user = member.user
    return ProjectMember(
        user_id=user.id,
        login_id=user.login_id,
        display_name=user.display_name,
        role=user.role,
        is_active=user.is_active,
        joined_at=member.joined_at,
    )


def _get_project_with_count_or_404(
    db: DbSession, project_id: int
) -> admin_projects_service.ProjectWithCount:
    """プロジェクトと、メンバーの数を返す。なければ 404。"""
    item = admin_projects_service.get_project(db, project_id)
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=PROJECT_NOT_FOUND_DETAIL)
    return item


def _get_project_or_404(db: DbSession, project_id: int) -> Project:
    """プロジェクトだけを返す（メンバーの数は数えない）。なければ 404。"""
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=PROJECT_NOT_FOUND_DETAIL)
    return project


def _name_taken() -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=PROJECT_NAME_TAKEN_DETAIL)


@router.get("", response_model=list[AdminProject])
def list_projects(db: DbSession) -> list[AdminProject]:
    """プロジェクトの一覧（アーカイブしたものも含む。ID の順）。"""
    return [_to_admin_project(item) for item in admin_projects_service.list_projects(db)]


@router.post(
    "",
    response_model=AdminProject,
    status_code=status.HTTP_201_CREATED,
    responses={409: {"description": "名称がすでに使われている"}},
)
def create_project(
    body: AdminProjectCreateRequest, actor: CurrentAdmin, db: DbSession
) -> AdminProject:
    """プロジェクトを作る。"""
    try:
        item = admin_projects_service.create_project(
            db,
            actor,
            body.name,
            body.description,
            chat=body.features.chat,
            image=body.features.image,
            rag=body.features.rag,
            image_search=body.features.image_search,
            model3d=body.features.model3d,
        )
    except admin_projects_service.ProjectNameTakenError:
        raise _name_taken() from None
    return _to_admin_project(item)


@router.get(
    "/{project_id}",
    response_model=AdminProject,
    responses={404: {"description": "プロジェクトがない"}},
)
def get_project(project_id: ProjectId, db: DbSession) -> AdminProject:
    """プロジェクトの情報（アーカイブしたものも含む）。"""
    return _to_admin_project(_get_project_with_count_or_404(db, project_id))


@router.patch(
    "/{project_id}",
    response_model=AdminProject,
    responses={
        404: {"description": "プロジェクトがない"},
        409: {"description": "名称がすでに使われている"},
    },
)
def update_project(
    project_id: ProjectId, body: AdminProjectUpdateRequest, actor: CurrentAdmin, db: DbSession
) -> AdminProject:
    """プロジェクトを変更する。送った項目だけを変える（features も、送った機能だけ）。"""
    # メンバーの数は変更で変わらないため、変更の前に一緒に取得する
    item = _get_project_with_count_or_404(db, project_id)
    # 省略した項目は None のまま（null は型の確認で 422 になる）
    features = body.features
    try:
        admin_projects_service.update_project(
            db,
            actor,
            item.project,
            name=body.name,
            description=body.description,
            chat=features.chat if features is not None else None,
            image=features.image if features is not None else None,
            rag=features.rag if features is not None else None,
            image_search=features.image_search if features is not None else None,
            model3d=features.model3d if features is not None else None,
            is_archived=body.is_archived,
        )
    except admin_projects_service.ProjectNameTakenError:
        raise _name_taken() from None
    # item.project は変更した値を持っている（コミットで値を読み直さない設定のため）
    return _to_admin_project(item)


@router.get(
    "/{project_id}/members",
    response_model=list[ProjectMember],
    responses={404: {"description": "プロジェクトがない"}},
)
def list_members(project_id: ProjectId, db: DbSession) -> list[ProjectMember]:
    """メンバーの一覧（無効なユーザーも含む。追加した順）。"""
    project = _get_project_or_404(db, project_id)
    return [_to_member(member) for member in admin_projects_service.list_members(db, project)]


@router.post(
    "/{project_id}/members",
    response_model=ProjectMember,
    status_code=status.HTTP_201_CREATED,
    responses={
        404: {"description": "プロジェクトまたはユーザーがない"},
        409: {"description": "すでにメンバー"},
    },
)
def add_member(
    project_id: ProjectId, body: ProjectMemberAddRequest, actor: CurrentAdmin, db: DbSession
) -> ProjectMember:
    """メンバーを追加する。無効なユーザーも追加できる。"""
    project = _get_project_or_404(db, project_id)
    try:
        member = admin_projects_service.add_member(db, actor, project, body.user_id)
    except admin_projects_service.UserNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=USER_NOT_FOUND_DETAIL
        ) from None
    except admin_projects_service.AlreadyMemberError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=ALREADY_MEMBER_DETAIL
        ) from None
    return _to_member(member)


@router.delete(
    "/{project_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses={404: {"description": "プロジェクトがない、またはメンバーではない"}},
)
def remove_member(
    project_id: ProjectId, user_id: UserId, actor: CurrentAdmin, db: DbSession
) -> Response:
    """メンバーから外す。そのユーザーのチャット履歴などのデータは削除しない。"""
    project = _get_project_or_404(db, project_id)
    try:
        admin_projects_service.remove_member(db, actor, project, user_id)
    except admin_projects_service.MemberNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=MEMBER_NOT_FOUND_DETAIL
        ) from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)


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
    project = _get_project_or_404(db, project_id)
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
    DB は同期版のため、スレッドで実行する（04_backend_base.md の「10.」）。
    """
    await run_in_threadpool(_get_project_or_404, db, project_id)
    names = list(dict.fromkeys(body.names))  # 重なった名前を1つにまとめる
    current = await run_in_threadpool(llm_models_service.project_llm_model_names, db, project_id)
    added = set(names) - set(current)
    # Ollama にあると確かめたモデルの名前（Ollama を呼ばなければ空）
    verified: set[str] = set()
    if added:
        verified = {model.name for model in await list_ollama_models_or_503(ollama, db)}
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
    project = _get_project_or_404(db, project_id)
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
    _get_project_or_404(db, project_id)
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
    await run_in_threadpool(_get_project_or_404, db, project_id)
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
    project = _get_project_or_404(db, project_id)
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
        comfyui.list_checkpoints,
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
    project = _get_project_or_404(db, project_id)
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
    project = _get_project_or_404(db, project_id)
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
    _get_project_or_404(db, project_id)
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
