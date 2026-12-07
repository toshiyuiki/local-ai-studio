"""API から forma-runner を呼ぶときの共通の処理（26_api_model3d.md の「4.」「5.」）。"""

import logging
from collections.abc import Awaitable, Callable

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api.errors import (
    FORMA_RUNNER_UNAVAILABLE_DETAIL,
    MODEL3D_CRASHED_DETAIL,
    MODEL3D_LOAD_NOT_ALLOWED_DETAIL,
    MODEL3D_SCRIPT_ERROR_DETAIL,
    MODEL3D_TIMEOUT_DETAIL,
    MODEL3D_TOO_LARGE_DETAIL,
)
from app.api.external_service import call_service_or_503
from app.core.config import get_settings
from app.services.forma_runner import (
    FormaRunnerError,
    FormaRunnerUnavailableError,
    FormaScriptError,
)

logger = logging.getLogger(__name__)


def script_error_detail(error: FormaScriptError) -> str:
    """台本から作れなかったときの 400 のメッセージ（26_api_model3d.md の「4.」の作成の表）。"""
    settings = get_settings()
    if error.code == "script_error":
        return MODEL3D_SCRIPT_ERROR_DETAIL.format(message=error.message)
    if error.code == "load_not_allowed":
        return MODEL3D_LOAD_NOT_ALLOWED_DETAIL
    if error.code == "timeout":
        return MODEL3D_TIMEOUT_DETAIL.format(seconds=f"{settings.forma_time_limit_sec:g}")
    if error.code == "too_large":
        return MODEL3D_TOO_LARGE_DETAIL.format(megabytes=f"{settings.forma_max_output_mb:g}")
    return MODEL3D_CRASHED_DETAIL


async def call_forma_runner_or_503[T](call: Callable[[], Awaitable[T]], db: Session) -> T:
    """forma-runner を呼んだ結果を返す。

    - 接続できない・タイムアウト・想定しない応答は 503
      （「3D モデルを作るサービスに接続できません」）。想定しない応答はログに出す
    - 台本から作れないとき（FormaScriptError）は 400（code ごとの文）

    呼ぶ前にトランザクションを終える（call_service_or_503。08_backend_additions.md の「2.」）。
    """
    try:
        # 想定しない応答（5xx・形の違い・base64 の誤り）も、利用者には接続できないときと同じに見せる
        return await call_service_or_503(
            call,
            db,
            detail=FORMA_RUNNER_UNAVAILABLE_DETAIL,
            unavailable=FormaRunnerUnavailableError,
            unexpected=FormaRunnerError,
            logger=logger,
            service_name="forma-runner",
        )
    except FormaScriptError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=script_error_detail(error)
        ) from None
