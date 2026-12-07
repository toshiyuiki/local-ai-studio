"""API から外部サービスを呼ぶときの共通の処理（08_backend_additions.md の「2.」「9.」）。

サービスごとの関数（app/api/ollama.py・comfyui.py・image_embedder.py・forma_runner.py・voice.py）
から使う。サービスごとの 400 への変換は、それぞれの関数で行う。
"""

import logging
from collections.abc import Awaitable, Callable

from fastapi import HTTPException, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

_logger = logging.getLogger(__name__)


async def call_service_or_503[T](
    call: Callable[[], Awaitable[T]],
    db: Session,
    *,
    detail: str,
    unavailable: type[Exception],
    unexpected: type[Exception] | tuple[type[Exception], ...] = (),
    logger: logging.Logger = _logger,
    service_name: str = "",
) -> T:
    """外部サービスを呼んだ結果を返す。

    - unavailable（接続できない・タイムアウト）は 503（detail）
    - unexpected（想定しない応答）も、利用者には接続できないときと同じに見せる（503・detail）。
      logger に「{service_name} から想定しない応答が返りました」を出す

    外部サービスを待つ間に DB の接続をトランザクションの途中のまま持ち続けないよう、
    呼ぶ前にトランザクションを終える（08_backend_additions.md の「2.」）。
    そのため、それまでに読んだ行は、次に使うときに読み直される。
    """
    await run_in_threadpool(db.rollback)
    try:
        return await call()
    except unavailable:
        pass
    except unexpected:
        logger.exception("%s から想定しない応答が返りました", service_name)
    raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=detail)
