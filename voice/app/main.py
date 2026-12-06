"""日本語の文章から声を作る API（GET /health・GET /voices・POST /synthesize）。
28_api_voice.md の「2.」。

呼ぶのは backend だけ。生成は 1 本ずつ順に行う（CPU を取り合わないため）。
BERT と声は起動したときには読み込まず、最初の生成のときに読み込む。
"""

import asyncio
import base64
import logging
from collections.abc import AsyncIterator, Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from importlib.metadata import version

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from app.config import Settings, get_settings
from app.synth import Engine, StyleBertVits2Engine, SynthError, Synthesizer, SynthParams
from app.voices import list_voices

logger = logging.getLogger("uvicorn.error")

STYLE_BERT_VITS2_VERSION = version("style-bert-vits2")
# 文章の長さの上限（文字）。backend と同じ（28_api_voice.md の「5.」）
MAX_TEXT_CHARS = 300
# 声の名前・スタイルの名前の長さの上限（文字）。backend と同じ（app/models/voice.py）
MAX_VOICE_CHARS = 100
MAX_STYLE_CHARS = 50
# 速さ・スタイルの強さ・声の高さの範囲と既定値。backend と同じ（app/schemas/voice.py。
# 28_api_voice.md の「5.」）。小数第 1 位までの確かめは backend で行う
SPEED_MIN = 0.5
SPEED_MAX = 2.0
STYLE_WEIGHT_MIN = 0.0
STYLE_WEIGHT_MAX = 10.0
PITCH_MIN = 0.7
PITCH_MAX = 1.3
NUMBER_DEFAULT = 1.0
# エラーの文の上限（文字）
MAX_MESSAGE_CHARS = 1000


class SynthesizeRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)
    voice: str = Field(min_length=1, max_length=MAX_VOICE_CHARS)
    style: str = Field(min_length=1, max_length=MAX_STYLE_CHARS)
    speed: float = Field(default=NUMBER_DEFAULT, ge=SPEED_MIN, le=SPEED_MAX)
    style_weight: float = Field(default=NUMBER_DEFAULT, ge=STYLE_WEIGHT_MIN, le=STYLE_WEIGHT_MAX)
    pitch: float = Field(default=NUMBER_DEFAULT, ge=PITCH_MIN, le=PITCH_MAX)

    @field_validator("text")
    @classmethod
    def reject_blank_and_nul(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("文章が空です")
        if "\x00" in value:
            raise ValueError("文章に NUL 文字があります")
        return value


class SynthesizeResponse(BaseModel):
    # FLAC を base64 にしたもの
    audio: str
    sample_rate: int
    duration_sec: float
    elapsed_ms: int
    style_bert_vits2_version: str


class VoiceResponse(BaseModel):
    name: str
    styles: list[str]


class HealthResponse(BaseModel):
    status: str
    style_bert_vits2_version: str


def create_app(
    settings_factory: Callable[[], Settings] = get_settings,
    engine_factory: Callable[[Settings], Engine] | None = None,
) -> FastAPI:
    """アプリを作る。テストでは engine_factory で生成の部分を偽物にする。"""

    def default_engine(settings: Settings) -> Engine:
        return StyleBertVits2Engine(settings.torch_num_threads)

    make_engine = engine_factory or default_engine

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        settings = settings_factory()
        app.state.settings = settings
        app.state.synthesizer = Synthesizer(settings, make_engine(settings))
        # 生成は、この 1 本のスレッドで順に行う（同時に来たリクエストは待たせる）。
        # asyncio.Lock と違い、待っている側が取り消されても、生成が重ならない
        executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="voice")
        app.state.executor = executor
        logger.info("Style-Bert-VITS2 %s を使います", STYLE_BERT_VITS2_VERSION)
        try:
            yield
        finally:
            executor.shutdown(wait=False, cancel_futures=True)

    app = FastAPI(title="ローカルAIスタジオ voice", lifespan=lifespan)

    @app.get("/health")
    async def health() -> HealthResponse:
        return HealthResponse(status="ok", style_bert_vits2_version=STYLE_BERT_VITS2_VERSION)

    @app.get("/voices")
    async def voices(request: Request) -> list[VoiceResponse]:
        # フォルダを読むだけなので、生成を待たせずに別のスレッドで読む
        found = await asyncio.to_thread(list_voices, request.app.state.settings.voices_dir)
        return [VoiceResponse(name=voice.name, styles=voice.styles) for voice in found]

    @app.post("/synthesize")
    async def synthesize(body: SynthesizeRequest, request: Request) -> SynthesizeResponse:
        state = request.app.state
        params = SynthParams(**body.model_dump())
        loop = asyncio.get_running_loop()
        try:
            result = await loop.run_in_executor(
                state.executor, state.synthesizer.synthesize, params
            )
        except SynthError as exc:
            raise HTTPException(
                status_code=400,
                detail={"code": exc.code, "message": exc.message[:MAX_MESSAGE_CHARS]},
            ) from exc
        return SynthesizeResponse(
            audio=base64.b64encode(result.flac).decode("ascii"),
            sample_rate=result.sample_rate,
            duration_sec=result.duration_sec,
            elapsed_ms=result.elapsed_ms,
            style_bert_vits2_version=STYLE_BERT_VITS2_VERSION,
        )

    return app


app = create_app()
