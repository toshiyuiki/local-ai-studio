"""起動時・終了時の処理（app/main.py の lifespan）の後片付けのテスト。04_backend_base.md の「19.」。

途中で例外が起きても、残りの後片付け（作業者を止める・HTTP クライアントを閉じる）を
続けることを確かめる。作業者を止めてからクライアントを閉じる順は、各作業者のテスト
（test_lifespan_starts_and_stops_*）で確かめる。
"""

import asyncio
import logging
from collections.abc import Callable
from typing import Any

import anyio
import httpx2
import pytest

import app.main as main
from app.core.config import get_settings

# app.state に置く HTTP クライアントの名前と、それを作るモジュール（作る順）
CLIENTS: list[tuple[str, Any]] = [
    ("ollama_http", main.ollama),
    ("comfyui_http", main.comfyui),
    ("image_embedder_http", main.image_embedder),
    ("forma_runner_http", main.forma_runner),
    ("voice_http", main.voice_client),
]


class CloseError(Exception):
    """テストで aclose が投げる例外。"""


class CreateError(Exception):
    """テストでクライアントを作るときに投げる例外。"""


def _record_clients(monkeypatch: pytest.MonkeyPatch) -> dict[str, httpx2.AsyncClient]:
    """作ったクライアントを名前ごとに記録するよう、create_http_client を包む。"""
    created: dict[str, httpx2.AsyncClient] = {}
    for name, module in CLIENTS:
        original: Callable[[str], httpx2.AsyncClient] = module.create_http_client

        def wrapper(
            base_url: str,
            name: str = name,
            original: Callable[[str], httpx2.AsyncClient] = original,
        ) -> httpx2.AsyncClient:
            client = original(base_url)
            created[name] = client
            return client

        monkeypatch.setattr(module, "create_http_client", wrapper)
    return created


@pytest.mark.anyio
async def test_close_error_does_not_skip_other_clients(monkeypatch: pytest.MonkeyPatch) -> None:
    """1つのクライアントの aclose が例外を投げても、ほかの4つは閉じ、その例外が外へ出る。"""
    original_create = main.comfyui.create_http_client
    failing: list[httpx2.AsyncClient] = []

    def create_failing_client(base_url: str) -> httpx2.AsyncClient:
        client = original_create(base_url)

        async def failing_aclose() -> None:
            raise CloseError

        failing.append(client)
        client.aclose = failing_aclose  # type: ignore[method-assign]
        return client

    monkeypatch.setattr(main.comfyui, "create_http_client", create_failing_client)

    with pytest.raises(CloseError):
        async with main.lifespan(main.app):
            pass

    for name, _ in CLIENTS:
        if name != "comfyui_http":
            assert getattr(main.app.state, name).is_closed, name
    # 閉じられなかったクライアントは、テストの中で閉じる
    del failing[0].aclose
    await failing[0].aclose()


@pytest.mark.anyio
async def test_failed_worker_is_logged_and_cleanup_continues(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """作業者が例外で終わっていても、ほかの作業者は止まり、クライアントは閉じ、例外は出ない。"""
    failed = asyncio.Event()
    started = asyncio.Event()
    cancelled: list[bool] = []

    async def failing_worker(*_: Any) -> None:
        failed.set()
        raise RuntimeError("作業者のテストの例外")

    async def waiting_worker(*_: Any) -> None:
        started.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            cancelled.append(True)
            raise

    # 例外で終わる作業者を先に始め、待ち続ける作業者をそのあとに始める
    monkeypatch.setattr(main, "run_embedding_worker", failing_worker)
    monkeypatch.setattr(main, "run_image_worker", waiting_worker)
    monkeypatch.setattr(get_settings(), "embedding_worker_enabled", True)
    monkeypatch.setattr(get_settings(), "image_worker_enabled", True)

    with caplog.at_level(logging.ERROR, logger="app.main"):
        async with main.lifespan(main.app):
            with anyio.fail_after(5):
                await failed.wait()
                await started.wait()
            # 例外で終わった作業者が終わりきるまで待つ
            await asyncio.sleep(0)

    assert cancelled == [True]
    for name, _ in CLIENTS:
        assert getattr(main.app.state, name).is_closed, name
    errors = [r for r in caplog.records if r.name == "app.main" and r.levelno == logging.ERROR]
    assert len(errors) == 1
    assert errors[0].exc_info is not None
    assert isinstance(errors[0].exc_info[1], RuntimeError)


@pytest.mark.anyio
async def test_create_error_closes_created_clients(monkeypatch: pytest.MonkeyPatch) -> None:
    """クライアントを作る途中で例外が起きると、それまでに作ったクライアントを閉じ、例外が出る。"""
    created = _record_clients(monkeypatch)

    def failing_create(base_url: str) -> httpx2.AsyncClient:
        raise CreateError

    monkeypatch.setattr(main.forma_runner, "create_http_client", failing_create)

    with pytest.raises(CreateError):
        async with main.lifespan(main.app):
            pytest.fail("起動できてしまった")

    assert set(created) == {"ollama_http", "comfyui_http", "image_embedder_http"}
    for name, client in created.items():
        assert client.is_closed, name
