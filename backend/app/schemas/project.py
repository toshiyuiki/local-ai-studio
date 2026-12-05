"""プロジェクトの利用の API（/api/projects/...）のレスポンスの型と、共通のプロジェクトの型。"""

from collections.abc import Sequence
from typing import Self

from pydantic import BaseModel

from app.models import ImageLibrary, KnowledgeBase, Project
from app.models.project import FEATURES, feature_column


class ProjectFeatures(BaseModel):
    """プロジェクトで有効な AI 機能。項目は FEATURES と同じにする（テストで確かめる）。"""

    chat: bool
    image: bool
    rag: bool
    # 画像検索（25_api_image_search.md の「5.」）
    image_search: bool
    # 3D モデル（26_api_model3d.md の「3.」）
    model3d: bool
    # 効果音（27_api_sound.md の「3.」）
    sound: bool
    # ボイス（28_api_voice.md の「4.」）
    voice: bool

    @classmethod
    def from_project(cls, project: Project) -> Self:
        """テーブルの {機能}_enabled の列を、features にまとめる。"""
        return cls(**{feature: getattr(project, feature_column(feature)) for feature in FEATURES})


class ProjectKnowledgeBaseSummary(BaseModel):
    """プロジェクトで使えるナレッジ（GET /api/projects/{project_id} の knowledge_bases）。"""

    id: int
    name: str
    description: str


class ProjectImageLibrarySummary(BaseModel):
    """プロジェクトで使える画像ライブラリ（GET /api/projects/{project_id} の image_libraries）。"""

    id: int
    name: str
    description: str


class ProjectResponse(BaseModel):
    """プロジェクトの情報（GET /api/projects/{project_id} のレスポンス）。"""

    id: int
    name: str
    description: str
    features: ProjectFeatures
    # プロジェクトで許可している LLM の名前（名前の順。21_api_llm_chat.md の「4.」）
    llm_models: list[str]
    # プロジェクトに割り当てた、アーカイブしていないナレッジ（名前の順。22_api_rag.md の「5.」）。
    # RAG が無効なプロジェクトでも返す
    knowledge_bases: list[ProjectKnowledgeBaseSummary]
    # プロジェクトで許可している画像生成モデル・LoRA の名前（名前の順。23_api_image.md の「4.」）。
    # 画像生成が無効なプロジェクトでも返す
    image_models: list[str]
    loras: list[str]
    # プロジェクトに割り当てた、アーカイブしていない画像ライブラリ（名前の順。
    # 25_api_image_search.md の「5.」）。画像検索が無効なプロジェクトでも返す
    image_libraries: list[ProjectImageLibrarySummary]

    @classmethod
    def from_project(
        cls,
        project: Project,
        llm_models: list[str],
        knowledge_bases: Sequence[KnowledgeBase],
        image_models: list[str],
        loras: list[str],
        image_libraries: Sequence[ImageLibrary],
    ) -> Self:
        """テーブルの行と、許可している LLM・画像生成モデル・LoRA の名前、
        ナレッジ・画像ライブラリから作る。"""
        return cls(
            id=project.id,
            name=project.name,
            description=project.description,
            features=ProjectFeatures.from_project(project),
            llm_models=llm_models,
            knowledge_bases=[
                ProjectKnowledgeBaseSummary(id=kb.id, name=kb.name, description=kb.description)
                for kb in knowledge_bases
            ],
            image_models=image_models,
            loras=loras,
            image_libraries=[
                ProjectImageLibrarySummary(id=lib.id, name=lib.name, description=lib.description)
                for lib in image_libraries
            ],
        )
