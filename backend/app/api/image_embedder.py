"""API から image-embedder を呼ぶときの共通の処理（25_api_image_search.md の「6.」「10.」）。

画像検索の API（feature/7-image-search）で使う。
"""

import logging
from collections.abc import Awaitable, Callable

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api.errors import (
    IMAGE_EMBEDDER_UNAVAILABLE_DETAIL,
    IMAGE_TOO_MANY_PIXELS_DETAIL,
    INVALID_IMAGE_DETAIL,
)
from app.api.external_service import call_service_or_503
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

    呼ぶ前にトランザクションを終える（call_service_or_503。08_backend_additions.md の「2.」）。
    """
    try:
        # 想定しない応答（5xx・形の違い・次元の違い）も、利用者には接続できないときと同じに見せる
        return await call_service_or_503(
            call,
            db,
            detail=IMAGE_EMBEDDER_UNAVAILABLE_DETAIL,
            unavailable=ImageEmbedderUnavailableError,
            unexpected=ImageEmbedderError,
            logger=logger,
            service_name="image-embedder",
        )
    except ImageEmbedderInvalidImageError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=INVALID_IMAGE_DETAIL
        ) from None
    except ImageEmbedderTooManyPixelsError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=IMAGE_TOO_MANY_PIXELS_DETAIL
        ) from None
