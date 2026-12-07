"""起動時・終了時の処理（app/main.py の lifespan）の後片付けのテスト。

08_backend_additions.md の「11.」「14.」の①。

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


def _make_close_fail(
    monkeypatch: pytest.MonkeyPatch, module: Any, failing: list[httpx2.AsyncClient]
) -> None:
    """module のクライアントの aclose が、モジュール名を持つ CloseError を投げるようにする。"""
    original_create = module.create_http_client

    def create_failing_client(base_url: str) -> httpx2.AsyncClient:
        client = original_create(base_url)

        async def failing_aclose() -> None:
            raise CloseError(module.__name__)

        failing.append(client)
        client.aclose = failing_aclose  # type: ignore[method-assign]
        return client

    monkeypatch.setattr(module, "create_http_client", create_failing_client)


async def _close_really(failing: list[httpx2.AsyncClient]) -> None:
    """閉じられなかったクライアントを、テストの中で閉じる。"""
    for client in failing:
        del client.aclose
        await client.aclose()


def _logged_close_errors(caplog: pytest.LogCaptureFixture) -> list[tuple[str, ...]]:
    """ログに出た、クライアントを閉じるときの CloseError の引数（ログに出た順）。"""
    return [
        record.exc_info[1].args
        for record in caplog.records
        if record.name == "app.main"
        and record.levelno == logging.ERROR
        and record.exc_info is not None
        and isinstance(record.exc_info[1], CloseError)
    ]


@pytest.mark.anyio
async def test_close_error_is_logged_and_other_clients_close(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """1つのクライアントの aclose が例外を投げても、ほかの4つは閉じ、例外はログに出て外へ出ない。"""
    failing: list[httpx2.AsyncClient] = []
    _make_close_fail(monkeypatch, main.comfyui, failing)
    try:
        with caplog.at_level(logging.ERROR, logger="app.main"):
            async with main.lifespan(main.app):
                pass

        for name, _ in CLIENTS:
            if name != "comfyui_http":
                assert getattr(main.app.state, name).is_closed, name
        assert _logged_close_errors(caplog) == [(main.comfyui.__name__,)]
    finally:
        await _close_really(failing)


@pytest.mark.anyio
async def test_two_close_errors_are_both_logged(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """2つの aclose が例外を投げると、ほかの3つは閉じ、2つの例外がどちらもログに出る。

    閉じる順は作った順の逆なので、forma-runner、ComfyUI の順にログに出る。
    """
    failing: list[httpx2.AsyncClient] = []
    _make_close_fail(monkeypatch, main.comfyui, failing)
    _make_close_fail(monkeypatch, main.forma_runner, failing)
    try:
        with caplog.at_level(logging.ERROR, logger="app.main"):
            async with main.lifespan(main.app):
                pass

        for name in ("ollama_http", "image_embedder_http", "voice_http"):
            assert getattr(main.app.state, name).is_closed, name
        assert _logged_close_errors(caplog) == [
            (main.forma_runner.__name__,),
            (main.comfyui.__name__,),
        ]
    finally:
        await _close_really(failing)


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
            # failing_worker は failed.set() と同じ実行の中で例外を投げるので、
            # ここではもう例外で終わっている（キャンセルより前に終わった作業者になる）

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


@pytest.mark.anyio
async def test_start_error_stops_started_workers(monkeypatch: pytest.MonkeyPatch) -> None:
    """作業者を始める途中で例外が起きると、始めたタスクはキャンセルされ、クライアントは閉じ、
    例外が出る。

    _start_workers は同期の関数なので、始めたタスクは一度も動かないうちにキャンセルされる。
    作業者が動き出したあとで止まることは、各作業者の test_lifespan_starts_and_stops_* で確かめる。
    """
    created = _record_clients(monkeypatch)
    # 偽物の作業者（waiting_worker）のタスクだけを記録する。asyncio.create_task は
    # プロセス全体で差し替わるので、ほかの所が作るタスクは数えない
    tasks: list[asyncio.Task[None]] = []
    original_create_task = asyncio.create_task

    def recording_create_task(coro: Any, **kwargs: Any) -> asyncio.Task[None]:
        task = original_create_task(coro, **kwargs)
        if getattr(coro, "__name__", None) == "waiting_worker":
            tasks.append(task)
        return task

    async def waiting_worker(*_: Any) -> None:
        await asyncio.Event().wait()

    def failing_start(*_: Any) -> None:
        raise CreateError

    # 埋め込みの作業者を始めたあと、生成の作業者を始めるところで例外にする
    monkeypatch.setattr(main.asyncio, "create_task", recording_create_task)
    monkeypatch.setattr(main, "run_embedding_worker", waiting_worker)
    monkeypatch.setattr(main, "run_image_worker", failing_start)
    monkeypatch.setattr(get_settings(), "embedding_worker_enabled", True)
    monkeypatch.setattr(get_settings(), "image_worker_enabled", True)

    with pytest.raises(CreateError):
        async with main.lifespan(main.app):
            pytest.fail("起動できてしまった")

    # 始めた埋め込みの作業者は、キャンセルされて終わっている
    assert len(tasks) == 1
    assert tasks[0].cancelled()
    assert set(created) == {name for name, _ in CLIENTS}
    for name, client in created.items():
        assert client.is_closed, name


@pytest.mark.anyio
@pytest.mark.parametrize("swallow_second_cancel", [False, True])
async def test_cancel_while_stopping_workers_is_raised_after_cleanup(
    monkeypatch: pytest.MonkeyPatch, swallow_second_cancel: bool
) -> None:
    """作業者を待っている間に lifespan のタスク自身がキャンセルされると、ほかの作業者も待ち、
    クライアントを閉じてから、キャンセルで終わる（08_backend_additions.md の「14.」の①）。

    swallow_second_cancel が True のときは、作業者が 2 回目のキャンセルを捕まえて正常に終わる
    （await worker が例外を投げなくても、キャンセルを見落とさない）。ほかの作業者がいると、その
    作業者のキャンセルで気づいてしまうので、このときは作業者を 1 つだけにする。
    """
    created = _record_clients(monkeypatch)
    with_other_worker = not swallow_second_cancel
    started = [asyncio.Event() for _ in range(2 if with_other_worker else 1)]
    stopping = asyncio.Event()
    finished: list[str] = []

    async def slow_worker(*_: Any) -> None:
        """キャンセルされても、すぐには終わらない作業者（止まるのに時間がかかる）。"""
        started[0].set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            stopping.set()
            # 2 回目のキャンセルで終わる（lifespan のタスクのキャンセルが、
            # 待たれているこのタスクに伝わる）
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                if not swallow_second_cancel:
                    raise
        finally:
            finished.append("slow")

    async def waiting_worker(*_: Any) -> None:
        started[1].set()
        try:
            await asyncio.Event().wait()
        finally:
            finished.append("waiting")

    # 止まるのに時間がかかる作業者を先に始め、lifespan がそれを待っている間にキャンセルする
    monkeypatch.setattr(main, "run_embedding_worker", slow_worker)
    monkeypatch.setattr(main, "run_image_worker", waiting_worker)
    monkeypatch.setattr(get_settings(), "embedding_worker_enabled", True)
    monkeypatch.setattr(get_settings(), "image_worker_enabled", with_other_worker)

    async def run_lifespan() -> None:
        async with main.lifespan(main.app):
            for event in started:
                await event.wait()

    task = asyncio.create_task(run_lifespan())
    with anyio.fail_after(5):
        await stopping.wait()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    assert task.cancelled()
    assert sorted(finished) == (["slow", "waiting"] if with_other_worker else ["slow"])
    assert set(created) == {name for name, _ in CLIENTS}
    for name, client in created.items():
        assert client.is_closed, name
