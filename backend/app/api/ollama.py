"""API から Ollama を呼ぶときの共通の処理。"""

from collections.abc import Awaitable, Callable

from sqlalchemy.orm import Session

from app.api.errors import OLLAMA_UNAVAILABLE_DETAIL
from app.api.external_service import call_service_or_503
from app.services.ollama import OllamaUnavailableError


async def call_ollama_or_503[T](call: Callable[[], Awaitable[T]], db: Session) -> T:
    """Ollama を呼んだ結果を返す。接続できない・エラーのときは 503。

    呼ぶ前にトランザクションを終える（call_service_or_503。08_backend_additions.md の「2.」）。
    """
    return await call_service_or_503(
        call, db, detail=OLLAMA_UNAVAILABLE_DETAIL, unavailable=OllamaUnavailableError
    )
