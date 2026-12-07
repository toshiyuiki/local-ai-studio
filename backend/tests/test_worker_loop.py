"""作業者のループ（app/services/worker_loop.py。08_backend_additions.md の「13.」の③）のテスト。

DB を使わず、戻す処理と 1 件の処理を偽物にして、ループの決まりだけを確かめる。
"""

import logging
from collections.abc import Awaitable, Callable

import anyio
import pytest

from app.services.worker_loop import run_worker_loop

LOGGER_NAME = "tests.worker_loop"


async def _run(
    reset: Callable[[], int],
    process: Callable[[], Awaitable[bool]],
    until: Callable[[], bool],
    idle_seconds: float = 0.01,
) -> None:
    """ループを始め、until() が真になったら止める。"""

    async def loop() -> None:
        await run_worker_loop(
            reset,
            process,
            logger=logging.getLogger(LOGGER_NAME),
            reset_message="戻した数 %s",
            error_message="作業者のエラー",
            idle_seconds=idle_seconds,
        )

    async with anyio.create_task_group() as tg:
        tg.start_soon(loop)
        with anyio.fail_after(5):
            while not until():
                await anyio.sleep(0.005)
        tg.cancel_scope.cancel()


@pytest.mark.anyio
async def test_reset_once_then_process(caplog: pytest.LogCaptureFixture) -> None:
    """最初に 1 回だけ戻してから、1 件ずつ処理する。戻した数はログに出す。"""
    calls: list[str] = []

    def reset() -> int:
        calls.append("reset")
        return 2

    async def process() -> bool:
        calls.append("process")
        return len(calls) < 4  # 2 件処理したら、処理するものがなくなる

    with caplog.at_level(logging.INFO, logger=LOGGER_NAME):
        await _run(reset, process, lambda: calls.count("process") >= 5)

    assert calls[0] == "reset"
    assert calls.count("reset") == 1
    assert [r.getMessage() for r in caplog.records if r.levelno == logging.INFO] == ["戻した数 2"]


@pytest.mark.anyio
async def test_no_log_when_nothing_reset(caplog: pytest.LogCaptureFixture) -> None:
    """戻した数が 0 なら、ログに出さない。"""
    processed: list[bool] = []

    async def process() -> bool:
        processed.append(True)
        return False

    with caplog.at_level(logging.INFO, logger=LOGGER_NAME):
        await _run(lambda: 0, process, lambda: len(processed) >= 2)

    assert [r for r in caplog.records if r.levelno == logging.INFO] == []


@pytest.mark.anyio
async def test_retry_reset_after_error(caplog: pytest.LogCaptureFixture) -> None:
    """戻す処理が失敗したら、エラーをログに出し、待ってから次の回にやり直す（それまで処理しない）。"""
    calls: list[str] = []

    def reset() -> int:
        calls.append("reset")
        if calls.count("reset") == 1:
            raise RuntimeError("DB に接続できません")
        return 0

    async def process() -> bool:
        calls.append("process")
        return False

    with caplog.at_level(logging.ERROR, logger=LOGGER_NAME):
        await _run(reset, process, lambda: "process" in calls)

    assert calls[:3] == ["reset", "reset", "process"]
    errors = [r for r in caplog.records if r.levelno == logging.ERROR]
    assert [r.getMessage() for r in errors] == ["作業者のエラー"]
    assert errors[0].exc_info is not None


@pytest.mark.anyio
async def test_continue_after_process_error() -> None:
    """1 件の処理で例外が起きても、ループは止まらずに続ける。"""
    calls: list[str] = []

    async def process() -> bool:
        calls.append("process")
        if len(calls) == 1:
            raise RuntimeError("想定しないエラー")
        return False

    await _run(lambda: 0, process, lambda: len(calls) >= 3)

    assert len(calls) >= 3


@pytest.mark.anyio
async def test_wait_only_when_nothing_processed() -> None:
    """処理したときは待たずに次へ進み、処理するものがないときだけ idle_seconds 待つ。"""
    calls: list[float] = []

    async def process() -> bool:
        calls.append(anyio.current_time())
        return len(calls) <= 3  # 3 件は続けて処理し、そのあとは処理するものがない

    await _run(lambda: 0, process, lambda: len(calls) >= 5, idle_seconds=0.2)

    # 続けて処理した間は待たない。処理するものがなかったあとは idle_seconds 待つ
    assert calls[3] - calls[0] < 0.1
    assert calls[4] - calls[3] >= 0.19
