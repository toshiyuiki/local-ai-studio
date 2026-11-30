"""API から Ollama を呼ぶときの共通の処理。"""

from fastapi import HTTPException, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.api.errors import OLLAMA_UNAVAILABLE_DETAIL
from app.services.ollama import OllamaClient, OllamaModel, OllamaUnavailableError


async def list_ollama_models_or_503(ollama: OllamaClient, db: Session) -> list[OllamaModel]:
    """Ollama にある LLM を返す。接続できない・エラーのときは 503。

    Ollama を待つ間に DB の接続をトランザクションの途中のまま持ち続けないよう、
    呼ぶ前にトランザクションを終える（04_backend_base.md の「10.」）。
    そのため、それまでに読んだ行は、次に使うときに読み直される。
    """
    await run_in_threadpool(db.rollback)
    try:
        return await ollama.list_models()
    except OllamaUnavailableError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=OLLAMA_UNAVAILABLE_DETAIL
        ) from None
