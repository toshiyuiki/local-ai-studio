"""管理者の API（/api/admin/...）のうち、ユーザー・プロジェクト・メンバーの型。

型の名前は、frontend の型（types.gen.ts）の名前になる（11_screen_user_project.md の「8.」）。
LLM・画像生成モデル・LoRA は admin_models.py、ナレッジは admin_knowledge.py、
画像ライブラリは admin_image_libraries.py（08_backend_additions.md の「12.」の②）。
"""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from app.db.base import BIGINT_MAX
from app.models.project import FEATURES
from app.schemas.auth import (
    DISPLAY_NAME_MAX_LENGTH,
    LOGIN_ID_PATTERN,
    PASSWORD_MAX_LENGTH,
    PASSWORD_MIN_LENGTH,
)
from app.schemas.project import ProjectFeatures
from app.schemas.validators import omittable, reject_nul

# プロジェクトの入力の規則（20_api_auth_user_project.md の「5. プロジェクトの管理」）
PROJECT_NAME_MAX_LENGTH = 100
PROJECT_DESCRIPTION_MAX_LENGTH = 1000


# 入力の規則を持つ文字列の型
LoginId = Annotated[str, Field(pattern=LOGIN_ID_PATTERN)]
DisplayName = Annotated[
    str, Field(min_length=1, max_length=DISPLAY_NAME_MAX_LENGTH), AfterValidator(reject_nul)
]
Password = Annotated[str, Field(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)]
Role = Literal["admin", "user"]
ProjectName = Annotated[
    str, Field(min_length=1, max_length=PROJECT_NAME_MAX_LENGTH), AfterValidator(reject_nul)
]
ProjectDescription = Annotated[
    str, Field(max_length=PROJECT_DESCRIPTION_MAX_LENGTH), AfterValidator(reject_nul)
]


# ---- ユーザー ----


class AdminUser(BaseModel):
    """ユーザーの情報（管理者向け）。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    login_id: str
    display_name: str
    role: Role
    is_active: bool
    created_at: datetime
    updated_at: datetime


class AdminUserProject(BaseModel):
    """ユーザーが参加しているプロジェクト（ユーザーの詳細で使う）。"""

    id: int
    name: str
    is_archived: bool
    joined_at: datetime


class AdminUserDetail(AdminUser):
    """ユーザーの詳細（ユーザーの情報と、参加しているプロジェクト）。"""

    projects: list[AdminUserProject]


class AdminUserCreateRequest(BaseModel):
    """ユーザーの作成のリクエスト。"""

    login_id: LoginId
    display_name: DisplayName
    password: Password
    role: Role


class AdminUserUpdateRequest(BaseModel):
    """ユーザーの変更のリクエスト。送った項目だけを変える（login_id は変えられない）。"""

    display_name: DisplayName = omittable()
    role: Role = omittable()
    is_active: bool = omittable()
    password: Password = omittable()


# ---- プロジェクト ----


class ProjectFeaturesCreate(BaseModel):
    """プロジェクトの作成で送る、有効な AI 機能。

    chat・image・rag は必須。image_search（フェーズ7で追加）は省略したら無効
    （25_api_image_search.md の「5.」）。項目は FEATURES と同じにする（テストで確かめる）。
    """

    chat: bool
    image: bool
    rag: bool
    image_search: bool = False
    # 3D モデル（フェーズ9で追加。省略したら無効。26_api_model3d.md の「3.」）
    model3d: bool = False
    # 効果音（フェーズ10で追加。省略したら無効。27_api_sound.md の「3.」）
    sound: bool = False
    # ボイス（フェーズ11で追加。省略したら無効。28_api_voice.md の「4.」）
    voice: bool = False


def _all_features_disabled() -> ProjectFeaturesCreate:
    return ProjectFeaturesCreate(**dict.fromkeys(FEATURES, False))


class AdminProject(BaseModel):
    """プロジェクトの情報（管理者向け）。"""

    id: int
    name: str
    description: str
    features: ProjectFeatures
    is_archived: bool
    member_count: int
    created_at: datetime
    updated_at: datetime


class AdminProjectCreateRequest(BaseModel):
    """プロジェクトの作成のリクエスト。説明を省略したら空、機能を省略したらすべて無効。"""

    name: ProjectName
    description: ProjectDescription = ""
    features: ProjectFeaturesCreate = Field(default_factory=_all_features_disabled)


class ProjectFeaturesUpdate(BaseModel):
    """プロジェクトの変更で送る、有効な AI 機能。送った機能だけを変える。

    項目は FEATURES と同じにする（テストで確かめる）。
    """

    chat: bool = omittable()
    image: bool = omittable()
    rag: bool = omittable()
    image_search: bool = omittable()
    model3d: bool = omittable()
    sound: bool = omittable()
    voice: bool = omittable()


class AdminProjectUpdateRequest(BaseModel):
    """プロジェクトの変更のリクエスト。送った項目だけを変える。"""

    name: ProjectName = omittable()
    description: ProjectDescription = omittable()
    features: ProjectFeaturesUpdate = omittable()
    is_archived: bool = omittable()


# ---- メンバー ----


class ProjectMember(BaseModel):
    """プロジェクトのメンバーの情報。"""

    user_id: int
    login_id: str
    display_name: str
    role: Role
    is_active: bool
    joined_at: datetime


class ProjectMemberAddRequest(BaseModel):
    """メンバーの追加のリクエスト。"""

    # DB の ID の範囲（1〜bigint の最大値）の外は 422 にする（DB のエラーを防ぐため）
    user_id: int = Field(ge=1, le=BIGINT_MAX)
