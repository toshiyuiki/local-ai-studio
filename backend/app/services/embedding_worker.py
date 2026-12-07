"""埋め込みの作業者（22_api_rag.md の「4.」）。

backend の起動時（app/main.py の lifespan）に asyncio のタスクとして1つだけ始め、終了時に止める。
pending の文書を ID の古い順に1件ずつ取り出し、チャンクに分けて Ollama で埋め込み、保存する。

DB の読み書きは、その時だけ新しい DB のセッションを開いてスレッドで実行し、Ollama を待つ間は
トランザクションを持たない（08_backend_additions.md の「2.」「3.」）。
テストでは作業者を始めず（EMBEDDING_WORKER_ENABLED=false）、process_next_document を直接呼ぶ。
"""

import logging
from dataclasses import dataclass
from itertools import batched

import anyio
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models import Document, DocumentChunk
from app.models.knowledge import (
    DOCUMENT_ERROR_MESSAGE_MAX_LENGTH,
    DOCUMENT_STATUS_ERROR,
    DOCUMENT_STATUS_PENDING,
    DOCUMENT_STATUS_PROCESSING,
    DOCUMENT_STATUS_READY,
)
from app.services.auth import now
from app.services.chunking import split_into_chunks
from app.services.embedding import EMBEDDING_MODEL_NOT_FOUND_MESSAGE, has_embedding_dimensions
from app.services.ollama import (
    OllamaClient,
    OllamaEmbedModelNotFoundError,
    OllamaUnavailableError,
)

logger = logging.getLogger(__name__)

# 一度に Ollama へ送るチャンクの数
EMBED_BATCH_SIZE = 8
# pending の文書がないときに、確かめ直すまでの秒数
IDLE_SECONDS = 3.0

# error_message（22_api_rag.md の「4.」の表。モデルがないときは app/services/embedding.py の
# EMBEDDING_MODEL_NOT_FOUND_MESSAGE）
EMBEDDING_OLLAMA_UNAVAILABLE_MESSAGE = "Ollama に接続できません"
EMBEDDING_FAILED_MESSAGE = "埋め込みを作れませんでした"


@dataclass(frozen=True)
class _ClaimedDocument:
    """処理中にした文書（スレッドの外へ渡すため、必要な値だけを写す）。"""

    id: int
    content: str


class EmbeddingDimensionError(Exception):
    """埋め込みの次元が、列の次元（768）と違う。"""


def reset_processing_documents() -> int:
    """processing の文書を pending に戻す（前回、途中で止まった文書をやり直すため）。

    起動したときに1回だけ呼ぶ。戻した文書の数を返す。
    """
    with SessionLocal() as db:
        result = db.execute(
            update(Document)
            .where(Document.status == DOCUMENT_STATUS_PROCESSING)
            .values(status=DOCUMENT_STATUS_PENDING, updated_at=now())
        )
        db.commit()
        return result.rowcount


def _claim_next_document() -> _ClaimedDocument | None:
    """pending の文書を ID の古い順に1件取り出し、processing にする（なければ None）。

    行をロックして取り出す。ほかの処理（削除など）がロックしている行は飛ばす。
    """
    with SessionLocal() as db:
        document = db.scalars(
            select(Document)
            .where(Document.status == DOCUMENT_STATUS_PENDING)
            .order_by(Document.id)
            .limit(1)
            .with_for_update(skip_locked=True)
        ).one_or_none()
        if document is None:
            return None
        document.status = DOCUMENT_STATUS_PROCESSING
        document.updated_at = now()
        db.commit()
        return _ClaimedDocument(id=document.id, content=document.content)


def _lock_processing_document(db: Session, document_id: int) -> Document | None:
    """文書の行をロックして返す。削除された・processing でないときは None。"""
    document = db.scalars(
        select(Document).where(Document.id == document_id).with_for_update()
    ).one_or_none()
    if document is None or document.status != DOCUMENT_STATUS_PROCESSING:
        return None
    return document


def _save_ready(
    document_id: int, chunks: list[str], embeddings: list[list[float]], model: str
) -> bool:
    """チャンクをまとめて保存し、ready にする。

    文書が削除されていた・processing でなかったときは、何も保存せずに False を返す。
    """
    with SessionLocal() as db:
        document = _lock_processing_document(db, document_id)
        if document is None:
            return False
        db.add_all(
            DocumentChunk(
                document_id=document_id, chunk_index=index, content=content, embedding=embedding
            )
            for index, (content, embedding) in enumerate(zip(chunks, embeddings, strict=True))
        )
        document.status = DOCUMENT_STATUS_READY
        document.chunk_count = len(chunks)
        document.embedding_model = model
        document.error_message = None
        document.updated_at = now()
        db.commit()
        return True


def _save_error(document_id: int, message: str) -> bool:
    """error にし、error_message に理由を入れる。チャンクは保存しない。

    文書が削除されていた・processing でなかったときは、何もせずに False を返す。
    """
    with SessionLocal() as db:
        document = _lock_processing_document(db, document_id)
        if document is None:
            return False
        document.status = DOCUMENT_STATUS_ERROR
        document.error_message = message[:DOCUMENT_ERROR_MESSAGE_MAX_LENGTH]
        document.updated_at = now()
        db.commit()
        return True


async def _embed_chunks(ollama: OllamaClient, model: str, chunks: list[str]) -> list[list[float]]:
    """チャンクを EMBED_BATCH_SIZE 件ずつ Ollama で埋め込む。

    次元が違えば EmbeddingDimensionError。
    """
    embeddings: list[list[float]] = []
    for batch in batched(chunks, EMBED_BATCH_SIZE, strict=False):
        vectors = await ollama.embed(model, batch)
        if not all(has_embedding_dimensions(vector) for vector in vectors):
            raise EmbeddingDimensionError
        embeddings.extend(vectors)
    return embeddings


async def process_next_document(ollama: OllamaClient, model: str) -> bool:
    """pending の文書を1件処理する。処理した文書があれば True、なければ False。

    失敗したら文書を error にし、理由を error_message に入れる（作ったチャンクは保存しない）。
    想定しない例外はログに出す。DB のエラーは呼び出し側（ループ）に投げる。
    """
    claimed = await run_in_threadpool(_claim_next_document)
    if claimed is None:
        return False
    chunks = split_into_chunks(claimed.content)
    try:
        embeddings = await _embed_chunks(ollama, model, chunks)
    except OllamaUnavailableError:
        message = EMBEDDING_OLLAMA_UNAVAILABLE_MESSAGE
    except OllamaEmbedModelNotFoundError:
        message = EMBEDDING_MODEL_NOT_FOUND_MESSAGE.format(model=model)
    except Exception:
        # 想定しない応答・次元の違い・そのほかの例外
        logger.exception("文書（ID %s）の埋め込みで、エラーが発生しました", claimed.id)
        message = EMBEDDING_FAILED_MESSAGE
    else:
        try:
            await run_in_threadpool(_save_ready, claimed.id, chunks, embeddings, model)
            return True
        except Exception:
            # 保存の段階の DB のエラーなど。processing のまま残さないよう、error にする
            logger.exception("文書（ID %s）の埋め込みの保存で、エラーが発生しました", claimed.id)
            message = EMBEDDING_FAILED_MESSAGE
    await _record_error(claimed.id, message)
    return True


def _return_to_pending(document_id: int) -> None:
    """processing の文書を pending に戻す（削除された・processing でないときは何もしない）。"""
    with SessionLocal() as db:
        document = _lock_processing_document(db, document_id)
        if document is None:
            return
        document.status = DOCUMENT_STATUS_PENDING
        document.updated_at = now()
        db.commit()


async def _record_error(document_id: int, message: str) -> None:
    """文書を error にする。

    error にできないとき（DB に一時的に接続できないなど）は、pending に戻して後でやり直す。
    それもできないときは、例外を呼び出し側（ループ）に投げる（文書は processing のまま残り、
    次の起動で pending に戻る）。
    """
    try:
        await run_in_threadpool(_save_error, document_id, message)
    except Exception:
        logger.exception("文書（ID %s）のエラーの記録で、エラーが発生しました", document_id)
        await run_in_threadpool(_return_to_pending, document_id)


async def run_embedding_worker(
    ollama: OllamaClient, model: str, idle_seconds: float = IDLE_SECONDS
) -> None:
    """埋め込みの作業者のループ。止める（キャンセルする）まで続ける。

    最初に processing の文書を pending に戻してから、pending の文書を1件ずつ処理する。
    pending の文書がない・DB のエラーのときは、idle_seconds 秒待ってから確かめ直す。
    """
    reset_done = False
    while True:
        try:
            if not reset_done:
                count = await run_in_threadpool(reset_processing_documents)
                reset_done = True
                if count:
                    logger.info("処理中だった文書 %s 件を、埋め込みの待ちに戻しました", count)
            processed = await process_next_document(ollama, model)
        except Exception:
            # DB に接続できないときなど。作業者は止めずに、待ってから続ける
            logger.exception("埋め込みの作業者で、エラーが発生しました")
            processed = False
        if not processed:
            await anyio.sleep(idle_seconds)
