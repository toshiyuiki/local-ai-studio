"""API から voice を呼ぶときの共通の処理（28_api_voice.md の「5.」）。"""

import logging
from collections.abc import Awaitable, Callable

from sqlalchemy.orm import Session

from app.api.errors import VOICE_UNAVAILABLE_DETAIL
from app.api.external_service import call_service_or_503
from app.services.voice_client import VoiceServiceError, VoiceUnavailableError

logger = logging.getLogger(__name__)


async def call_voice_or_503[T](call: Callable[[], Awaitable[T]], db: Session) -> T:
    """voice を呼んだ結果を返す。接続できない・想定しない応答は 503。想定しない応答はログに出す。

    呼ぶ前にトランザクションを終える（call_service_or_503。08_backend_additions.md の「2.」）。
    """
    return await call_service_or_503(
        call,
        db,
        detail=VOICE_UNAVAILABLE_DETAIL,
        unavailable=VoiceUnavailableError,
        unexpected=VoiceServiceError,
        logger=logger,
        service_name="voice",
    )
