"""画像生成の API（/api/projects/{project_id}/image-generations...）の型。

型の名前は、frontend の型（types.gen.ts）の名前になる（23_api_image.md の「8.」の表）。
"""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field, model_validator

from app.models.generation import GENERATION_SEED_MAX
from app.schemas.validators import reject_nul

# プロンプト・ネガティブプロンプトの最大の長さ
IMAGE_PROMPT_MAX_LENGTH = 1000
# 1つの生成で使える LoRA の数
IMAGE_GENERATION_LORAS_MAX_COUNT = 3
# 選べる幅と高さの組（512×512、512×768、768×512）
IMAGE_SIZES = frozenset({(512, 512), (512, 768), (768, 512)})
# シードの最大値は効果音と共通（app/models/generation.py の GENERATION_SEED_MAX）

ImageGenerationStatus = Literal["queued", "running", "completed", "error", "canceled"]
ImageSampler = Literal["lcm", "euler"]


def _reject_blank(value: str) -> str:
    """空白だけの文字列を拒む（422）。"""
    if not value.strip():
        raise ValueError("空白だけのプロンプトは使えません")
    return value


ImagePrompt = Annotated[
    str,
    Field(min_length=1, max_length=IMAGE_PROMPT_MAX_LENGTH),
    AfterValidator(reject_nul),
    AfterValidator(_reject_blank),
]
ImageNegativePrompt = Annotated[
    str, Field(max_length=IMAGE_PROMPT_MAX_LENGTH), AfterValidator(reject_nul)
]


class ImageGenerationLora(BaseModel):
    """生成で使う LoRA と強さ。"""

    # プロジェクトで許可している LoRA のどれか（違えば 400）
    name: str
    # −2.0〜2.0（小数第2位で丸めて保存する）
    strength: float = Field(ge=-2.0, le=2.0, allow_inf_nan=False)


class GeneratedImage(BaseModel):
    """生成した画像（中身は「画像の取得」の API で取り出す）。"""

    id: int
    # 生成の中の順番（0 から）
    index: int


class ImageGeneration(BaseModel):
    """生成の情報。"""

    id: int
    status: ImageGenerationStatus
    # queued のときだけ、自分より先にある queued・running の生成の数（ほかのユーザーの分も数える）
    queue_position: int | None
    prompt: str
    negative_prompt: str
    model: str
    loras: list[ImageGenerationLora]
    width: int
    height: int
    sampler: ImageSampler
    steps: int
    cfg: float
    seed: int
    batch_size: int
    # completed のときだけ（index の順）。ほかの状態では空
    images: list[GeneratedImage]
    # error のときだけ
    error_message: str | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


class ImageGenerationCreateRequest(BaseModel):
    """生成の作成のリクエスト。"""

    prompt: ImagePrompt
    negative_prompt: ImageNegativePrompt = ""
    # プロジェクトで許可している画像生成モデルのどれか（違えば 400）
    model: str
    # 選んだ順。同じ LoRA を2回選んだら 422
    loras: list[ImageGenerationLora] = Field(
        default_factory=list, max_length=IMAGE_GENERATION_LORAS_MAX_COUNT
    )
    # 幅と高さは IMAGE_SIZES の組のどれか
    width: int
    height: int
    sampler: ImageSampler
    steps: int = Field(ge=1, le=30)
    # 小数第1位で丸めて保存する
    cfg: float = Field(ge=1.0, le=10.0, allow_inf_nan=False)
    # null・省略なら backend が乱数で決める
    seed: int | None = Field(default=None, ge=0, le=GENERATION_SEED_MAX)
    batch_size: int = Field(ge=1, le=4)

    @model_validator(mode="after")
    def _check(self) -> "ImageGenerationCreateRequest":
        if (self.width, self.height) not in IMAGE_SIZES:
            raise ValueError("幅と高さは 512×512、512×768、768×512 のどれかにしてください")
        names = [lora.name for lora in self.loras]
        if len(names) != len(set(names)):
            raise ValueError("同じ LoRA を2回選ぶことはできません")
        return self


class ImageGenerationCancelRequest(BaseModel):
    """生成の取り消しのリクエスト（項目なし。本文は {}）。"""
