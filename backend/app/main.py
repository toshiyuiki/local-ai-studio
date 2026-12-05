"""FastAPI アプリの作成と、ルーターの登録。"""

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response, status
from fastapi.responses import JSONResponse

from app.api.router import api_router
from app.core.config import get_settings
from app.db.session import SessionLocal
from app.services import comfyui, forma_runner, image_embedder, voice_client
from app.services.embedding_worker import run_embedding_worker
from app.services.image_embedding_worker import run_image_embedding_worker
from app.services.image_worker import run_image_worker
from app.services.initial_admin import create_initial_admin
from app.services.ollama import OllamaClient, create_http_client
from app.services.sound_worker import run_sound_worker
from app.services.voice_worker import run_voice_worker

logger = logging.getLogger(__name__)


def _setup_app_logging() -> None:
    """アプリのログ（app 配下）を INFO 以上で表示する。

    Uvicorn は自身のログだけを設定するため、設定しないとアプリの INFO のログ
    （最初の管理者を作ったことなど）が表示されない。
    """
    app_logger = logging.getLogger("app")
    if app_logger.handlers:
        return
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(levelname)s:     %(name)s - %(message)s"))
    app_logger.addHandler(handler)
    app_logger.setLevel(logging.INFO)


# 状態を変えるメソッド。本文が JSON のリクエストだけを受け付ける（CSRF 対策）
STATE_CHANGING_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
UNSUPPORTED_MEDIA_TYPE_DETAIL = "Content-Type は application/json にしてください"


def _setup_initial_admin() -> None:
    """ユーザーが1人もいなければ、最初の管理者を作る（テストのときは作らない）。"""
    settings = get_settings()
    if settings.app_env == "test":
        return
    try:
        with SessionLocal() as db:
            create_initial_admin(
                db, settings.initial_admin_login_id, settings.initial_admin_password
            )
    except Exception:
        # 作れなくても backend は起動を続ける（原因はログで確かめる）
        logger.exception("最初の管理者の作成で、エラーが発生しました")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """起動時と終了時の処理。"""
    _setup_initial_admin()
    settings = get_settings()
    # Ollama を呼ぶ HTTP クライアントは1つ作って使い回し、終了時に閉じる
    app.state.ollama_http = create_http_client(settings.ollama_base_url)
    # ComfyUI を呼ぶ HTTP クライアントも同じく1つ作る（接続先が違うため、Ollama とは別にする）
    app.state.comfyui_http = comfyui.create_http_client(settings.comfyui_base_url)
    # image-embedder を呼ぶ HTTP クライアントも1つ作る（25_api_image_search.md の「10.」）
    app.state.image_embedder_http = image_embedder.create_http_client(
        settings.image_embedder_base_url
    )
    # forma-runner を呼ぶ HTTP クライアントも1つ作る（26_api_model3d.md の「8.」）
    app.state.forma_runner_http = forma_runner.create_http_client(settings.forma_runner_base_url)
    # voice を呼ぶ HTTP クライアントも1つ作る（28_api_voice.md の「9.」）
    app.state.voice_http = voice_client.create_http_client(settings.voice_base_url)
    workers: list[asyncio.Task[None]] = []
    # 埋め込みの作業者を1つ始める（テストでは始めない。22_api_rag.md の「4.」）
    if settings.embedding_worker_enabled:
        workers.append(
            asyncio.create_task(
                run_embedding_worker(OllamaClient(app.state.ollama_http), settings.embedding_model)
            )
        )
    # 生成の作業者を1つ始める（テストでは始めない。23_api_image.md の「5.」）。
    # Ollama と ComfyUI は互いを待たせないよう、埋め込みの作業者とは別のタスクにする
    if settings.image_worker_enabled:
        workers.append(
            asyncio.create_task(run_image_worker(comfyui.ComfyUIClient(app.state.comfyui_http)))
        )
    # 画像の特徴を作る作業者を1つ始める（テストでは始めない。25_api_image_search.md の「4.」）。
    # image-embedder を待つ間にほかの作業者を待たせないよう、別のタスクにする
    if settings.image_embedding_worker_enabled:
        workers.append(
            asyncio.create_task(
                run_image_embedding_worker(
                    image_embedder.ImageEmbedderClient(app.state.image_embedder_http)
                )
            )
        )
    # 効果音の作業者を1つ始める（テストでは始めない。27_api_sound.md の「4.」）。
    # 画像生成の作業者とは別のタスクにする（ComfyUI は受け取った順に1件ずつ実行する）
    if settings.sound_worker_enabled:
        workers.append(
            asyncio.create_task(run_sound_worker(comfyui.ComfyUIClient(app.state.comfyui_http)))
        )
    # ボイスの作業者を1つ始める（テストでは始めない。28_api_voice.md の「3.」）。
    # voice を待つ間にほかの作業者を待たせないよう、別のタスクにする
    if settings.voice_worker_enabled:
        workers.append(
            asyncio.create_task(run_voice_worker(voice_client.VoiceClient(app.state.voice_http)))
        )
    try:
        yield
    finally:
        # HTTP クライアントを閉じる前に、作業者を止める（途中の文書は次の起動でやり直し、
        # 途中の生成は次の起動で error にし、途中の画像は次の起動でやり直す）
        for worker in workers:
            worker.cancel()
        for worker in workers:
            with contextlib.suppress(asyncio.CancelledError):
                await worker
        await app.state.ollama_http.aclose()
        await app.state.comfyui_http.aclose()
        await app.state.image_embedder_http.aclose()
        await app.state.forma_runner_http.aclose()
        await app.state.voice_http.aclose()


async def require_json_content_type(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    """/api 配下の状態を変えるリクエストで、Content-Type が application/json でなければ 415。

    本文のない API（ログアウトなど）も、ヘッダーだけを確かめる。ほかのサイトから
    application/json を付けて送るには CORS のプリフライトが必要になり、backend は CORS を
    許可しないため、SameSite=Lax の Cookie と合わせて CSRF を防げる。
    """
    path = request.url.path
    if request.method in STATE_CHANGING_METHODS and (path == "/api" or path.startswith("/api/")):
        content_type = request.headers.get("content-type", "")
        if not content_type.strip().lower().startswith("application/json"):
            return JSONResponse(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                content={"detail": UNSUPPORTED_MEDIA_TYPE_DETAIL},
            )
    return await call_next(request)


def create_app() -> FastAPI:
    """FastAPI アプリを作成する。"""
    _setup_app_logging()
    app = FastAPI(
        title="ローカルAIスタジオ API",
        version="0.1.0",
        # API はすべて /api から始めるため、API ドキュメントも /api 配下に置く
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
        lifespan=lifespan,
    )
    app.middleware("http")(require_json_content_type)
    app.include_router(api_router)
    return app


app = create_app()
