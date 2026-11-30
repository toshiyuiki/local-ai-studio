"""画像の特徴を作る API（GET /health・POST /embed）。25_api_image_search.md の「2.」。

呼ぶのは backend だけ。1 件ずつ順に処理する（CPU を取り合わないため）。
"""

import asyncio
import base64
import logging
from collections.abc import AsyncIterator, Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel

from app.config import get_settings
from app.images import ImageError, decode_base64, load_image, make_thumbnail
from app.models import Embedder, ModelEmbedder

logger = logging.getLogger("uvicorn.error")


class EmbedRequest(BaseModel):
    # 画像のファイルを base64 にしたもの
    image: str


class EmbedResponse(BaseModel):
    width: int
    height: int
    format: str
    # 長い辺 256px の WebP を base64 にしたもの
    thumbnail: str
    character: list[float]
    similar: list[float]
    models: dict[str, str]


class HealthResponse(BaseModel):
    status: str
    models: dict[str, str]


def load_model_embedder() -> Embedder:
    """本物のモデルを読み込む（起動時に1回）。"""
    return ModelEmbedder(get_settings())


def process_image(embedder: Embedder, data: str) -> EmbedResponse:
    """base64 の画像から、大きさ・形式・サムネイル・特徴を作る（スレッドで実行する）。"""
    loaded = load_image(decode_base64(data))
    image = loaded.image
    thumbnail = make_thumbnail(image)
    embeddings = embedder.embed(image)
    return EmbedResponse(
        width=image.width,
        height=image.height,
        format=loaded.format,
        thumbnail=base64.b64encode(thumbnail).decode("ascii"),
        character=embeddings.character,
        similar=embeddings.similar,
        models=embedder.models,
    )


def create_app(embedder_factory: Callable[[], Embedder] = load_model_embedder) -> FastAPI:
    """アプリを作る。テストでは embedder_factory で偽物を渡す。"""

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # 読み込みに失敗したら例外のまま止め、起動しない
        logger.info("モデルを読み込みます")
        app.state.embedder = await asyncio.to_thread(embedder_factory)
        # 計算は、この 1 本のスレッドで順に行う（同時に来たリクエストは待たせる）。
        # asyncio.Lock と違い、待っている側が取り消されても、計算が重ならない
        executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="embed")
        app.state.executor = executor
        logger.info("モデルを読み込みました：%s", app.state.embedder.models)
        try:
            yield
        finally:
            executor.shutdown(wait=False, cancel_futures=True)

    app = FastAPI(title="ローカルAIスタジオ image-embedder", lifespan=lifespan)

    @app.get("/health")
    async def health(request: Request) -> HealthResponse:
        return HealthResponse(status="ok", models=request.app.state.embedder.models)

    @app.post("/embed")
    async def embed(body: EmbedRequest, request: Request) -> EmbedResponse:
        state = request.app.state
        loop = asyncio.get_running_loop()
        try:
            # 1 件ずつ計算する（lifespan の executor）
            return await loop.run_in_executor(
                state.executor, process_image, state.embedder, body.image
            )
        except ImageError as exc:
            raise HTTPException(status_code=400, detail=exc.code) from exc

    return app


app = create_app()
