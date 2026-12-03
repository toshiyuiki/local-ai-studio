"""3D モデルの台本を計算する API（GET /health・GET /guide・POST /eval・POST /convert）。
26_api_model3d.md の「2.」。

呼ぶのは backend だけ。1 本ずつ順に計算する（CPU を取り合わないため）。
"""

import asyncio
import base64
import binascii
import logging
from collections.abc import AsyncIterator, Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal, TypeVar

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field, field_validator

from app.config import EXPECTED_FORMA_VERSION, Settings, get_settings
from app.runner import FormaError, FormaRunner

logger = logging.getLogger("uvicorn.error")

# 台本の長さの上限（文字）
MAX_SCRIPT_CHARS = 20_000
# LLM 用の説明に足す注意（Forma の版を上げたら見直す）
GUIDE_NOTES_PATH = Path(__file__).with_name("guide_notes.md")

T = TypeVar("T")


class EvalRequest(BaseModel):
    script: str = Field(min_length=1, max_length=MAX_SCRIPT_CHARS)

    @field_validator("script")
    @classmethod
    def reject_blank_and_nul(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("台本が空です")
        if "\x00" in value:
            raise ValueError("台本に NUL 文字があります")
        return value


class EvalStats(BaseModel):
    size: list[float]
    vertex_count: int
    face_count: int
    components: int
    watertight: bool


class EvalResponse(BaseModel):
    # GLB を base64 にしたもの
    glb: str
    # プレビューの PNG を base64 にしたもの
    preview_png: str
    stats: EvalStats
    warnings: list[str]
    elapsed_ms: int
    forma_version: str


class ConvertRequest(BaseModel):
    # GLB を base64 にしたもの
    glb: str
    format: Literal["stl"]


class ConvertResponse(BaseModel):
    # 変換したファイル（バイナリの STL）を base64 にしたもの
    data: str


class HealthResponse(BaseModel):
    status: str
    forma_version: str


def build_guide(spec: str) -> str:
    """LLM 用の説明：Forma の言語の説明の後ろに、試しで分かった注意を付ける。"""
    notes = GUIDE_NOTES_PATH.read_text(encoding="utf-8").strip()
    return f"{spec.strip()}\n\n{notes}\n"


def to_base64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def create_app(settings_factory: Callable[[], Settings] = get_settings) -> FastAPI:
    """アプリを作る。テストでは settings_factory で上限を小さくした設定を渡す。"""

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        runner = FormaRunner(settings_factory())
        # 版が違えば例外のまま止め、起動しない
        version = await asyncio.to_thread(runner.version)
        if version != EXPECTED_FORMA_VERSION:
            raise RuntimeError(
                f"Forma の版が違います：{version}（想定は {EXPECTED_FORMA_VERSION}）"
            )
        app.state.runner = runner
        app.state.forma_version = version
        app.state.guide = build_guide(await asyncio.to_thread(runner.spec))
        # 計算は、この 1 本のスレッドで順に行う（同時に来たリクエストは待たせる）。
        # asyncio.Lock と違い、待っている側が取り消されても、計算が重ならない
        executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="forma")
        app.state.executor = executor
        logger.info("Forma %s を使います", version)
        try:
            yield
        finally:
            executor.shutdown(wait=False, cancel_futures=True)

    app = FastAPI(title="ローカルAIスタジオ forma-runner", lifespan=lifespan)

    async def run_serially(request: Request, func: Callable[..., T], *args: object) -> T:
        """lifespan の executor で 1 本ずつ動かす。FormaError は 400 にする。"""
        loop = asyncio.get_running_loop()
        try:
            return await loop.run_in_executor(request.app.state.executor, func, *args)
        except FormaError as exc:
            raise HTTPException(
                status_code=400, detail={"code": exc.code, "message": exc.message}
            ) from exc

    @app.get("/health")
    async def health(request: Request) -> HealthResponse:
        return HealthResponse(status="ok", forma_version=request.app.state.forma_version)

    @app.get("/guide", response_class=PlainTextResponse)
    async def guide(request: Request) -> PlainTextResponse:
        return PlainTextResponse(request.app.state.guide, media_type="text/plain; charset=utf-8")

    @app.post("/eval")
    async def evaluate(body: EvalRequest, request: Request) -> EvalResponse:
        state = request.app.state
        result = await run_serially(request, state.runner.evaluate, body.script)
        return EvalResponse(
            glb=to_base64(result.glb),
            preview_png=to_base64(result.preview_png),
            stats=EvalStats(
                size=result.stats.size,
                vertex_count=result.stats.vertex_count,
                face_count=result.stats.face_count,
                components=result.stats.components,
                watertight=result.stats.watertight,
            ),
            warnings=result.warnings,
            elapsed_ms=result.elapsed_ms,
            forma_version=state.forma_version,
        )

    @app.post("/convert")
    async def convert(body: ConvertRequest, request: Request) -> ConvertResponse:
        try:
            glb = base64.b64decode(body.glb, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise HTTPException(
                status_code=400,
                detail={"code": "invalid_glb", "message": "GLB の base64 を読めません"},
            ) from exc
        if not glb:
            raise HTTPException(
                status_code=400, detail={"code": "invalid_glb", "message": "GLB が空です"}
            )
        data = await run_serially(request, request.app.state.runner.convert_to_stl, glb)
        return ConvertResponse(data=to_base64(data))

    return app


app = create_app()
