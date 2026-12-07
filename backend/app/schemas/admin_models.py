"""管理者の API のうち、LLM・画像生成モデル・LoRA のリクエスト・レスポンスの型。

型の名前は、frontend の型（types.gen.ts）の名前になる。schemas/admin.py から分けた
（08_backend_additions.md の「12.」の②）。
"""

import re
from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field

from app.models.image import IMAGE_MODEL_NAME_MAX_LENGTH, LORA_NAME_MAX_LENGTH
from app.models.llm import LLM_MODEL_NAME_MAX_LENGTH
from app.schemas.validators import reject_nul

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


# ---- LLM のファイルからの取り込み（21_api_llm_chat.md の「9.」） ----

# 取り込むファイルの名前の最大の文字数
LLM_IMPORT_FILE_NAME_MAX_LENGTH = 255

# 取り込むモデルの名前：英小文字・数字・「.」「_」「-」（先頭は英小文字か数字）。
# 後ろに「:」とタグ（同じ文字）を 1 つ付けられる
_LLM_IMPORT_MODEL_NAME_PATTERN = re.compile(r"[a-z0-9][a-z0-9._-]*(:[a-z0-9][a-z0-9._-]*)?")
LLM_IMPORT_MODEL_NAME_MESSAGE = (
    "モデル名は、英小文字・数字・「.」「_」「-」で入力してください"
    "（「:」のあとにタグを付けられます）"
)
# タグを付けなかったときに付けるタグ（Ollama と同じ）
DEFAULT_MODEL_TAG = ":latest"


def normalize_import_model_name(value: str) -> str:
    """取り込むモデルの名前を確かめ、タグがなければ「:latest」を付ける（422）。

    付けたあとの名前も、許可の表の列（LLM_MODEL_NAME_MAX_LENGTH 文字）に入る長さにする。
    """
    if not _LLM_IMPORT_MODEL_NAME_PATTERN.fullmatch(value):
        raise ValueError(LLM_IMPORT_MODEL_NAME_MESSAGE)
    name = value if ":" in value else value + DEFAULT_MODEL_TAG
    if len(name) > LLM_MODEL_NAME_MAX_LENGTH:
        raise ValueError(
            f"モデル名は、タグ（付けないときは「{DEFAULT_MODEL_TAG}」）を含めて"
            f" {LLM_MODEL_NAME_MAX_LENGTH} 文字以内にしてください"
        )
    return name


class LlmImportFile(BaseModel):
    """取り込みのフォルダにある、取り込める GGUF のファイル。"""

    file_name: str
    # 大きさ（バイト）
    size: int
    # ファイルの更新日時
    modified_at: datetime


class LlmImportRequest(BaseModel):
    """ファイルを Ollama に取り込むリクエスト。"""

    file_name: Annotated[
        str,
        Field(min_length=1, max_length=LLM_IMPORT_FILE_NAME_MAX_LENGTH),
        AfterValidator(reject_nul),
    ]
    # タグがなければ「:latest」を付けた名前になる
    model_name: Annotated[
        str,
        Field(min_length=1, max_length=LLM_MODEL_NAME_MAX_LENGTH),
        AfterValidator(normalize_import_model_name),
    ]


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
