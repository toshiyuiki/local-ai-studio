"""API から外部サービスを呼ぶときの共通の処理（app/api/external_service.py）のテスト。"""

import logging
from collections.abc import Awaitable, Callable

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api.external_service import call_service_or_503
from app.api.forma_runner import call_forma_runner_or_503
from app.api.image_embedder import call_image_embedder_or_503
from app.api.voice import call_voice_or_503
from app.db.session import SessionLocal
from app.services.forma_runner import FormaRunnerError
from app.services.image_embedder import ImageEmbedderError
from app.services.voice_client import VoiceServiceError


class _UnavailableError(Exception):
    pass


class _UnexpectedError(Exception):
    pass


class _OtherError(Exception):
    pass


async def _call_raising(error: Exception, **options: object) -> None:
    async def call() -> None:
        raise error

    with SessionLocal() as db:
        await call_service_or_503(
            call, db, detail="接続できません", unavailable=_UnavailableError, **options
        )


@pytest.mark.anyio
async def test_returns_result() -> None:
    """成功したら、呼んだ結果をそのまま返す。"""

    async def call() -> str:
        return "ok"

    with SessionLocal() as db:
        result = await call_service_or_503(
            call, db, detail="接続できません", unavailable=_UnavailableError
        )

    assert result == "ok"


@pytest.mark.anyio
async def test_unavailable_is_503(caplog: pytest.LogCaptureFixture) -> None:
    """接続できないときは 503。ログには出さない。"""
    with caplog.at_level(logging.ERROR), pytest.raises(HTTPException) as raised:
        await _call_raising(_UnavailableError())

    assert raised.value.status_code == 503
    assert raised.value.detail == "接続できません"
    assert not caplog.records


@pytest.mark.anyio
async def test_unexpected_is_503_and_logged(caplog: pytest.LogCaptureFixture) -> None:
    """想定しない応答も 503 にし、渡したロガーに、サービスの名前を付けてログを出す。"""
    logger = logging.getLogger("tests.external_service")
    with (
        caplog.at_level(logging.ERROR, logger=logger.name),
        pytest.raises(HTTPException) as raised,
    ):
        await _call_raising(
            _UnexpectedError(), unexpected=_UnexpectedError, logger=logger, service_name="svc"
        )

    assert raised.value.status_code == 503
    assert raised.value.detail == "接続できません"
    [record] = caplog.records
    assert record.name == logger.name
    assert record.getMessage() == "svc から想定しない応答が返りました"
    assert record.exc_info is not None


@pytest.mark.anyio
async def test_other_errors_are_not_converted() -> None:
    """unavailable・unexpected でない例外は、そのまま上げる。

    unexpected を渡さなければ、想定しない応答の例外も捕まえない。
    """
    with pytest.raises(_OtherError):
        await _call_raising(_OtherError(), unexpected=_UnexpectedError)
    with pytest.raises(_UnexpectedError):
        await _call_raising(_UnexpectedError())


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("call_or_503", "error", "logger_name", "message"),
    [
        (
            call_forma_runner_or_503,
            FormaRunnerError,
            "app.api.forma_runner",
            "forma-runner から想定しない応答が返りました",
        ),
        (
            call_image_embedder_or_503,
            ImageEmbedderError,
            "app.api.image_embedder",
            "image-embedder から想定しない応答が返りました",
        ),
        (
            call_voice_or_503,
            VoiceServiceError,
            "app.api.voice",
            "voice から想定しない応答が返りました",
        ),
    ],
    ids=["forma-runner", "image-embedder", "voice"],
)
async def test_service_logs_unexpected(
    caplog: pytest.LogCaptureFixture,
    call_or_503: Callable[[Callable[[], Awaitable[None]], Session], Awaitable[None]],
    error: type[Exception],
    logger_name: str,
    message: str,
) -> None:
    """サービスごとの関数は、それぞれのロガーとサービスの名前を渡す。"""

    async def call() -> None:
        raise error

    with (
        SessionLocal() as db,
        caplog.at_level(logging.ERROR, logger=logger_name),
        pytest.raises(HTTPException) as raised,
    ):
        await call_or_503(call, db)

    assert raised.value.status_code == 503
    [record] = caplog.records
    assert record.name == logger_name
    assert record.getMessage() == message
