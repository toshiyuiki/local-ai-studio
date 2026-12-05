"""効果音の API（/api/projects/{project_id}/sound-generations...）の型。

型の名前は、frontend の型（types.gen.ts）の名前になる（27_api_sound.md の「8.」の表）。
"""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field

from app.models.generation import GENERATION_SEED_MAX
from app.schemas.validators import reject_nul

# 説明・除きたい音の最大の長さ
SOUND_PROMPT_MAX_LENGTH = 500
# 長さ（秒）の範囲（0.1 秒刻み）・ステップ数の範囲と、ステップ数の既定値（27_api_sound.md の「1.」）
SOUND_SECONDS_MIN = 0.1
SOUND_SECONDS_MAX = 10.0
# 長さの刻みを確かめるときの誤差（0.3 は 2 進数では 0.1 の 3 倍ちょうどにならないため）
_SECONDS_TOLERANCE = 1e-6
SOUND_STEPS_MIN = 10
SOUND_STEPS_MAX = 50
SOUND_STEPS_DEFAULT = 25
# シードの最大値は画像生成と共通（app/models/generation.py の GENERATION_SEED_MAX）

# 画像生成と同じ値
SoundGenerationStatus = Literal["queued", "running", "completed", "error", "canceled"]


def _reject_blank(value: str) -> str:
    """空白だけの文字列を拒む（422）。"""
    if not value.strip():
        raise ValueError("空白だけの説明は使えません")
    return value


def _to_tenths(value: float) -> float:
    """長さを小数第 1 位までの数にする。0.1 の倍数でなければ拒む（422）。"""
    tenths = round(value * 10)
    if abs(value * 10 - tenths) > _SECONDS_TOLERANCE:
        raise ValueError("長さは 0.1 秒刻みで指定してください")
    return tenths / 10


SoundSeconds = Annotated[
    float,
    Field(ge=SOUND_SECONDS_MIN, le=SOUND_SECONDS_MAX),
    AfterValidator(_to_tenths),
]

SoundPrompt = Annotated[
    str,
    Field(min_length=1, max_length=SOUND_PROMPT_MAX_LENGTH),
    AfterValidator(reject_nul),
    AfterValidator(_reject_blank),
]
SoundNegativePrompt = Annotated[
    str, Field(max_length=SOUND_PROMPT_MAX_LENGTH), AfterValidator(reject_nul)
]


class SoundGeneration(BaseModel):
    """効果音の生成の情報。音の中身は「音の取得」の API で取り出す。"""

    id: int
    status: SoundGenerationStatus
    # queued のときだけ、自分より先にある queued・running の効果音の生成の数
    # （ほかのユーザーの分も数える。画像生成の待ちは数えない）
    queue_position: int | None
    prompt: str
    negative_prompt: str
    # 長さ（秒。小数第 1 位まで）
    seconds: float
    steps: int
    seed: int
    # completed のときだけ、音（FLAC）の大きさ（バイト）
    audio_size: int | None
    # error のときだけ
    error_message: str | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


class SoundGenerationCreateRequest(BaseModel):
    """効果音の生成の作成のリクエスト。"""

    # 英語で入力する（言語は確かめない）
    prompt: SoundPrompt
    negative_prompt: SoundNegativePrompt = ""
    # 0.1〜10.0 秒（0.1 秒刻み）
    seconds: SoundSeconds
    steps: int = Field(default=SOUND_STEPS_DEFAULT, ge=SOUND_STEPS_MIN, le=SOUND_STEPS_MAX)
    # null・省略なら backend が乱数で決める
    seed: int | None = Field(default=None, ge=0, le=GENERATION_SEED_MAX)


class SoundGenerationCancelRequest(BaseModel):
    """効果音の生成の取り消しのリクエスト（項目なし。本文は {}）。"""
