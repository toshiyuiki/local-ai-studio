"""管理者の API（/api/admin/...）のリクエスト・レスポンスの型。

型の名前は、frontend の型（types.gen.ts）の名前になる（11_screen_user_project.md の「8.」）。
"""

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from app.db.base import BIGINT_MAX
from app.models.image import IMAGE_MODEL_NAME_MAX_LENGTH, LORA_NAME_MAX_LENGTH
from app.models.image_library import IMAGE_LIBRARY_NAME_MAX_LENGTH, LIBRARY_IMAGE_NAME_MAX_LENGTH
from app.models.knowledge import DOCUMENT_NAME_MAX_LENGTH, KNOWLEDGE_BASE_NAME_MAX_LENGTH
from app.models.llm import LLM_MODEL_NAME_MAX_LENGTH
from app.models.project import FEATURES
from app.schemas.auth import (
    DISPLAY_NAME_MAX_LENGTH,
    LOGIN_ID_PATTERN,
    PASSWORD_MAX_LENGTH,
    PASSWORD_MIN_LENGTH,
)
from app.schemas.project import ProjectFeatures
from app.schemas.validators import StrictBase64Bytes, reject_nul

# プロジェクトの入力の規則（20_api_auth_user_project.md の「5. プロジェクトの管理」）
PROJECT_NAME_MAX_LENGTH = 100
PROJECT_DESCRIPTION_MAX_LENGTH = 1000
# ナレッジの説明の最大の長さ（22_api_rag.md の「3.」）
KNOWLEDGE_BASE_DESCRIPTION_MAX_LENGTH = 1000


def _drop_default(schema: dict[str, Any]) -> None:
    """OpenAPI のスキーマから既定値（null）を消す。

    変更のリクエストの項目は「省略できるが、null は送れない」ため、型（string など）と
    合わない既定値 null を API ドキュメント・frontend の型に出さないようにする。
    """
    schema.pop("default", None)


def _omittable() -> Any:
    """変更のリクエストで、省略できる（null は送れない）項目の既定値。

    既定値の None は検証されないため、省略したときだけ None になる。null を送ると 422。
    送った項目は model_fields_set で判断する。
    """
    return Field(default=None, json_schema_extra=_drop_default)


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

    display_name: DisplayName = _omittable()
    role: Role = _omittable()
    is_active: bool = _omittable()
    password: Password = _omittable()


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

    chat: bool = _omittable()
    image: bool = _omittable()
    rag: bool = _omittable()
    image_search: bool = _omittable()
    model3d: bool = _omittable()
    sound: bool = _omittable()
    voice: bool = _omittable()


class AdminProjectUpdateRequest(BaseModel):
    """プロジェクトの変更のリクエスト。送った項目だけを変える。"""

    name: ProjectName = _omittable()
    description: ProjectDescription = _omittable()
    features: ProjectFeaturesUpdate = _omittable()
    is_archived: bool = _omittable()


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


# ---- LLM（21_api_llm_chat.md の「3.」） ----

# プロジェクトで許可する LLM を、一度に設定できる数
PROJECT_LLM_MODELS_MAX_COUNT = 50

LlmModelName = Annotated[
    str, Field(min_length=1, max_length=LLM_MODEL_NAME_MAX_LENGTH), AfterValidator(reject_nul)
]


class AdminLlmModel(BaseModel):
    """Ollama にある LLM の情報（管理者向け）。"""

    name: str
    # パラメータ数（例：494.03M）。Ollama が返さなければ null
    parameter_size: str | None
    # サイズ（バイト）
    size: int
    # Ollama に入れた日時
    modified_at: datetime
    # そのモデルを許可しているプロジェクトの数（アーカイブしたものも含む）
    project_count: int


class ProjectLlmModel(BaseModel):
    """プロジェクトで許可している LLM。"""

    name: str
    # 許可した日時
    created_at: datetime


class ProjectLlmModelsUpdateRequest(BaseModel):
    """プロジェクトで許可する LLM の設定のリクエスト。送った一覧で、許可をまとめて置き換える。"""

    names: list[LlmModelName] = Field(max_length=PROJECT_LLM_MODELS_MAX_COUNT)


# ---- 画像生成モデル・LoRA（23_api_image.md の「3.」） ----

# プロジェクトで許可する画像生成モデル・LoRA を、一度に設定できる数
PROJECT_IMAGE_MODELS_MAX_COUNT = 50
PROJECT_LORAS_MAX_COUNT = 50

ImageModelName = Annotated[
    str, Field(min_length=1, max_length=IMAGE_MODEL_NAME_MAX_LENGTH), AfterValidator(reject_nul)
]
LoraName = Annotated[
    str, Field(min_length=1, max_length=LORA_NAME_MAX_LENGTH), AfterValidator(reject_nul)
]


class AdminImageModel(BaseModel):
    """ComfyUI にある画像生成モデル（チェックポイント）の情報（管理者向け）。"""

    # ComfyUI が返すファイル名
    name: str
    # そのモデルを許可しているプロジェクトの数（アーカイブしたものも含む）
    project_count: int


class ProjectImageModel(BaseModel):
    """プロジェクトで許可している画像生成モデル。"""

    name: str
    # 許可した日時
    created_at: datetime


class ProjectImageModelsUpdateRequest(BaseModel):
    """プロジェクトで許可する画像生成モデルの設定のリクエスト。送った一覧でまとめて置き換える。"""

    names: list[ImageModelName] = Field(max_length=PROJECT_IMAGE_MODELS_MAX_COUNT)


class AdminLora(BaseModel):
    """ComfyUI にある LoRA の情報（管理者向け）。"""

    # ComfyUI が返すファイル名
    name: str
    # その LoRA を許可しているプロジェクトの数（アーカイブしたものも含む）
    project_count: int


class ProjectLora(BaseModel):
    """プロジェクトで許可している LoRA。"""

    name: str
    # 許可した日時
    created_at: datetime


class ProjectLorasUpdateRequest(BaseModel):
    """プロジェクトで許可する LoRA の設定のリクエスト。送った一覧でまとめて置き換える。"""

    names: list[LoraName] = Field(max_length=PROJECT_LORAS_MAX_COUNT)


# ---- ナレッジ（22_api_rag.md の「3.」） ----

# 文書の本文の最大の文字数
DOCUMENT_CONTENT_MAX_LENGTH = 300_000
# プロジェクトに割り当てるナレッジを、一度に設定できる数
PROJECT_KNOWLEDGE_BASES_MAX_COUNT = 50


def _reject_path_separators(value: str) -> str:
    """文書の名前に、パスの区切り（/ とバックスラッシュ）を含むものを拒む（422）。"""
    if "/" in value or "\\" in value:
        raise ValueError("/ と \\ は使えません")
    return value


def _reject_blank(value: str) -> str:
    """空白・改行だけの文字列を拒む（422）。"""
    if not value.strip():
        raise ValueError("空白・改行だけの文字列は登録できません")
    return value


KnowledgeBaseName = Annotated[
    str, Field(min_length=1, max_length=KNOWLEDGE_BASE_NAME_MAX_LENGTH), AfterValidator(reject_nul)
]
KnowledgeBaseDescription = Annotated[
    str, Field(max_length=KNOWLEDGE_BASE_DESCRIPTION_MAX_LENGTH), AfterValidator(reject_nul)
]
DocumentName = Annotated[
    str,
    Field(min_length=1, max_length=DOCUMENT_NAME_MAX_LENGTH),
    AfterValidator(reject_nul),
    AfterValidator(_reject_path_separators),
]
# 文字数の確認は、改行をそろえる前の文字列で行う（画面の確認と同じ文字列で数えるため）
DocumentContent = Annotated[
    str,
    Field(min_length=1, max_length=DOCUMENT_CONTENT_MAX_LENGTH),
    AfterValidator(reject_nul),
    AfterValidator(_reject_blank),
]
KnowledgeBaseIdValue = Annotated[int, Field(ge=1, le=BIGINT_MAX)]


class AdminKnowledgeBase(BaseModel):
    """ナレッジの情報（管理者向け）。"""

    id: int
    name: str
    description: str
    is_archived: bool
    # 文書の数（状態を問わない）
    document_count: int
    # 割り当てているプロジェクトの数（アーカイブしたプロジェクトも含む）
    project_count: int
    created_at: datetime
    updated_at: datetime


class KnowledgeBaseCreateRequest(BaseModel):
    """ナレッジの作成のリクエスト。説明を省略したら空。"""

    name: KnowledgeBaseName
    description: KnowledgeBaseDescription = ""


class KnowledgeBaseUpdateRequest(BaseModel):
    """ナレッジの変更のリクエスト。送った項目だけを変える。"""

    name: KnowledgeBaseName = _omittable()
    description: KnowledgeBaseDescription = _omittable()
    is_archived: bool = _omittable()


DocumentStatus = Literal["pending", "processing", "ready", "error"]


class KnowledgeDocument(BaseModel):
    """文書の情報（本文は含めない）。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    # 本文の文字数
    char_count: int
    # 作ったチャンクの数（ready になるまで 0）
    chunk_count: int
    status: DocumentStatus
    # error のときの理由（それ以外は null）
    error_message: str | None
    created_at: datetime
    # 状態が変わった日時
    updated_at: datetime


class KnowledgeDocumentCreateRequest(BaseModel):
    """文書の登録のリクエスト。画面でファイルをテキストとして読み、名前と本文を送る。"""

    name: DocumentName
    content: DocumentContent


class KnowledgeDocumentRetryRequest(BaseModel):
    """文書の埋め込みのやり直しのリクエスト（項目なし。本文は {}）。"""


class ProjectKnowledgeBase(BaseModel):
    """プロジェクトに割り当てたナレッジ。"""

    id: int
    name: str
    is_archived: bool
    # 割り当てた日時
    created_at: datetime


class ProjectKnowledgeBasesUpdateRequest(BaseModel):
    """プロジェクトに割り当てるナレッジの設定のリクエスト。送った一覧で、まとめて置き換える。"""

    knowledge_base_ids: list[KnowledgeBaseIdValue] = Field(
        max_length=PROJECT_KNOWLEDGE_BASES_MAX_COUNT
    )


# ---- 画像ライブラリ（25_api_image_search.md の「3.」） ----

# 画像ライブラリの説明の最大の長さ（ナレッジと同じ）
IMAGE_LIBRARY_DESCRIPTION_MAX_LENGTH = 1000
# プロジェクトに割り当てる画像ライブラリを、一度に設定できる数
PROJECT_IMAGE_LIBRARIES_MAX_COUNT = 50

ImageLibraryName = Annotated[
    str, Field(min_length=1, max_length=IMAGE_LIBRARY_NAME_MAX_LENGTH), AfterValidator(reject_nul)
]
ImageLibraryDescription = Annotated[
    str, Field(max_length=IMAGE_LIBRARY_DESCRIPTION_MAX_LENGTH), AfterValidator(reject_nul)
]
LibraryImageName = Annotated[
    str,
    Field(min_length=1, max_length=LIBRARY_IMAGE_NAME_MAX_LENGTH),
    AfterValidator(reject_nul),
    AfterValidator(_reject_path_separators),
]
ImageLibraryIdValue = Annotated[int, Field(ge=1, le=BIGINT_MAX)]


class ImageLibrary(BaseModel):
    """画像ライブラリの情報（管理者向け）。"""

    id: int
    name: str
    description: str
    is_archived: bool
    # 画像の数（状態を問わない）
    image_count: int
    # 割り当てているプロジェクトの数（アーカイブしたプロジェクトも含む）
    project_count: int
    created_at: datetime
    updated_at: datetime


class ImageLibraryCreate(BaseModel):
    """画像ライブラリの作成のリクエスト。説明を省略したら空。"""

    name: ImageLibraryName
    description: ImageLibraryDescription = ""


class ImageLibraryUpdate(BaseModel):
    """画像ライブラリの変更のリクエスト。送った項目だけを変える。"""

    name: ImageLibraryName = _omittable()
    description: ImageLibraryDescription = _omittable()
    is_archived: bool = _omittable()


LibraryImageStatus = Literal["pending", "processing", "ready", "error"]


class LibraryImage(BaseModel):
    """ライブラリの画像の情報（画像のバイト列・サムネイル・特徴は含めない）。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    # 元の画像の形式（中身から決めたもの）
    content_type: Literal["image/jpeg", "image/png", "image/webp"]
    # 元の画像のバイト数
    byte_size: int
    # 幅・高さ（ready になるまで null）
    width: int | None
    height: int | None
    status: LibraryImageStatus
    # error のときの理由（それ以外は null）
    error_message: str | None
    created_at: datetime
    # 状態が変わった日時
    updated_at: datetime


class LibraryImageCreate(BaseModel):
    """画像の登録のリクエスト。画面で画像を base64 にして、名前と一緒に1枚ずつ送る。"""

    name: LibraryImageName
    # 画像のファイルの base64（RFC 4648、改行なし。data: で始まる形は 422）。
    # 戻したバイト列の大きさ・形式は、サービスで確かめる（400）
    data: StrictBase64Bytes


class ProjectImageLibrary(BaseModel):
    """プロジェクトに割り当てた画像ライブラリ。"""

    id: int
    name: str
    is_archived: bool
    # 割り当てた日時
    created_at: datetime


class ProjectImageLibrariesUpdate(BaseModel):
    """プロジェクトに割り当てる画像ライブラリの設定のリクエスト。送った一覧でまとめて置き換える。"""

    library_ids: list[ImageLibraryIdValue] = Field(max_length=PROJECT_IMAGE_LIBRARIES_MAX_COUNT)
