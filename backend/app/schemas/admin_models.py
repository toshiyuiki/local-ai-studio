"""管理者の API のうち、LLM・画像生成モデル・LoRA のリクエスト・レスポンスの型。

型の名前は、frontend の型（types.gen.ts）の名前になる。schemas/admin.py から分けた
（04_backend_base.md の「20.」の②）。
"""

from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field

from app.models.image import IMAGE_MODEL_NAME_MAX_LENGTH, LORA_NAME_MAX_LENGTH
from app.models.llm import LLM_MODEL_NAME_MAX_LENGTH
from app.schemas.validators import (
    reject_nul,
)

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
