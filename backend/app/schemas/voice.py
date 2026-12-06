"""ボイスの API（/api/projects/{project_id}/voices・voice-generations...）の型。

型の名前は、frontend の型（types.gen.ts）の名前になる（28_api_voice.md の「8.」の表）。
"""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field

from app.models.voice import VOICE_NAME_MAX_LENGTH, VOICE_STYLE_MAX_LENGTH
from app.schemas.validators import blank_rejector, reject_nul, tenths_validator

# 文章の最大の長さ（28_api_voice.md の「1.」）
VOICE_TEXT_MAX_LENGTH = 300
# 速さ・スタイルの強さ・声の高さの範囲と既定値（どれも小数第 1 位まで）
VOICE_SPEED_MIN = 0.5
VOICE_SPEED_MAX = 2.0
VOICE_STYLE_WEIGHT_MIN = 0.0
VOICE_STYLE_WEIGHT_MAX = 10.0
VOICE_PITCH_MIN = 0.7
VOICE_PITCH_MAX = 1.3
VOICE_NUMBER_DEFAULT = 1.0

# 画像生成・効果音と同じ値
VoiceGenerationStatus = Literal["queued", "running", "completed", "error", "canceled"]

# 空白だけの文章を拒む（422）
_reject_blank = blank_rejector("空白だけの文章は使えません")
# 小数第 1 位までの数にする。0.1 の倍数でなければ拒む（422。効果音の長さと同じ決まり）
_to_tenths = tenths_validator("小数第 1 位までで指定してください")


VoiceText = Annotated[
    str,
    Field(min_length=1, max_length=VOICE_TEXT_MAX_LENGTH),
    AfterValidator(reject_nul),
    AfterValidator(_reject_blank),
]
VoiceName = Annotated[
    str, Field(min_length=1, max_length=VOICE_NAME_MAX_LENGTH), AfterValidator(reject_nul)
]
VoiceStyle = Annotated[
    str, Field(min_length=1, max_length=VOICE_STYLE_MAX_LENGTH), AfterValidator(reject_nul)
]
VoiceSpeed = Annotated[
    float, Field(ge=VOICE_SPEED_MIN, le=VOICE_SPEED_MAX), AfterValidator(_to_tenths)
]
VoiceStyleWeight = Annotated[
    float,
    Field(ge=VOICE_STYLE_WEIGHT_MIN, le=VOICE_STYLE_WEIGHT_MAX),
    AfterValidator(_to_tenths),
]
VoicePitch = Annotated[
    float, Field(ge=VOICE_PITCH_MIN, le=VOICE_PITCH_MAX), AfterValidator(_to_tenths)
]


class VoiceInfo(BaseModel):
    """使える声（voice の GET /voices の 1 件）。"""

    name: str
    # スタイルの名前（声のモデルの並び）
    styles: list[str]


class VoiceGeneration(BaseModel):
    """ボイスの生成の情報。音の中身は「音の取得」の API で取り出す。"""

    id: int
    status: VoiceGenerationStatus
    # queued のときだけ、自分より先にある queued・running のボイスの生成の数
    # （ほかのユーザーの分も数える。画像生成・効果音の待ちは数えない）
    queue_position: int | None
    text: str
    voice: str
    style: str
    speed: float
    style_weight: float
    pitch: float
    # completed のときだけ、音（FLAC）の大きさ（バイト）と長さ（秒。小数第 1 位まで）
    audio_size: int | None
    audio_seconds: float | None
    # error のときだけ
    error_message: str | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


class VoiceGenerationCreateRequest(BaseModel):
    """ボイスの生成の作成のリクエスト。声・スタイルがあるかは voice に問い合わせて確かめる。"""

    # 改行は使える（行ごとに分けて読む）
    text: VoiceText
    voice: VoiceName
    style: VoiceStyle
    speed: VoiceSpeed = VOICE_NUMBER_DEFAULT
    style_weight: VoiceStyleWeight = VOICE_NUMBER_DEFAULT
    pitch: VoicePitch = VOICE_NUMBER_DEFAULT


class VoiceGenerationCancelRequest(BaseModel):
    """ボイスの生成の取り消しのリクエスト（項目なし。本文は {}）。"""
