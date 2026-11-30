"""ヘルスチェック API。"""

import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.db.session import get_db

logger = logging.getLogger(__name__)

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    """ヘルスチェックの結果。"""

    status: Literal["ok", "error"]
    db: Literal["ok", "error"]


@router.get(
    "/health",
    response_model=HealthResponse,
    responses={503: {"model": HealthResponse, "description": "DB に接続できない"}},
)
def health(response: Response, db: Annotated[Session, Depends(get_db)]) -> HealthResponse:
    """アプリと DB の状態を返す。DB に接続できないときは 503 を返す。"""
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError:
        logger.exception("ヘルスチェックで DB への接続に失敗しました")
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return HealthResponse(status="error", db="error")
    return HealthResponse(status="ok", db="ok")
