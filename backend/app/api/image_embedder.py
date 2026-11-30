"""API から image-embedder を呼ぶときの共通の処理（25_api_image_search.md の「6.」「10.」）。

画像検索の API（feature/7-image-search）で使う。
"""

import logging
from collections.abc import Awaitable, Callable

from fastapi import HTTPException, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.api.errors import (
    IMAGE_EMBEDDER_UNAVAILABLE_DETAIL,
    IMAGE_TOO_MANY_PIXELS_DETAIL,
    INVALID_IMAGE_DETAIL,
)
from app.services.image_embedder import (
    ImageEmbedderError,
    ImageEmbedderInvalidImageError,
    ImageEmbedderTooManyPixelsError,
    ImageEmbedderUnavailableError,
)

logger = logging.getLogger(__name__)


async def call_image_embedder_or_503[T](call: Callable[[], Awaitable[T]], db: Session) -> T:
    """image-embedder を呼んだ結果を返す。

    - 接続できない・タイムアウト・想定しない応答は 503
      （「画像の特徴を作るサービスに接続できません」）。想定しない応答はログに出す
    - 画像として読めないときは 400（「画像として読み込めませんでした」）、
      画素数が多すぎるときは 400（「画像の画素数が多すぎます（4,000 万画素まで）」）

    image-embedder を待つ間に DB の接続をトランザクションの途中のまま持ち続けないよう、
    呼ぶ前にトランザクションを終える（04_backend_base.md の「10.」）。
    """
    await run_in_threadpool(db.rollback)
    try:
        return await call()
    except ImageEmbedderUnavailableError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=IMAGE_EMBEDDER_UNAVAILABLE_DETAIL,
        ) from None
    except ImageEmbedderError:
        # 想定しない応答（5xx・形の違い・次元の違い）も、利用者には接続できないときと同じに見せる
        logger.exception("image-embedder から想定しない応答が返りました")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=IMAGE_EMBEDDER_UNAVAILABLE_DETAIL,
        ) from None
    except ImageEmbedderInvalidImageError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=INVALID_IMAGE_DETAIL
        ) from None
    except ImageEmbedderTooManyPixelsError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=IMAGE_TOO_MANY_PIXELS_DETAIL
        ) from None
