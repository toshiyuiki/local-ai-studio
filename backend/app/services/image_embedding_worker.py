"""画像の特徴を作る作業者（25_api_image_search.md の「4.」）。

backend の起動時（app/main.py の lifespan）に asyncio のタスクとして1つだけ始め、終了時に止める。
pending の画像を ID の古い順に1枚ずつ取り出し、image-embedder で大きさ・サムネイル・2つの特徴を
作って保存する。ナレッジの埋め込みの作業者（app/services/embedding_worker.py）と同じ流れで、
別のタスクにする（Ollama と image-embedder は別のコンテナで、互いを待たせないため）。

DB の読み書きは、その時だけ新しい DB のセッションを開いてスレッドで実行し、image-embedder を
待つ間はトランザクションを持たない。
テストでは作業者を始めず（IMAGE_EMBEDDING_WORKER_ENABLED=false）、process_next_image を直接呼ぶ。
"""

import logging
from dataclasses import dataclass

import anyio
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select, update
from sqlalchemy.orm import Session, undefer

from app.db.session import SessionLocal
from app.models import LibraryImage
from app.models.image_library import (
    LIBRARY_IMAGE_ERROR_MESSAGE_MAX_LENGTH,
    LIBRARY_IMAGE_STATUS_ERROR,
    LIBRARY_IMAGE_STATUS_PENDING,
    LIBRARY_IMAGE_STATUS_PROCESSING,
    LIBRARY_IMAGE_STATUS_READY,
)
from app.services.auth import now
from app.services.image_embedder import (
    ImageEmbedderClient,
    ImageEmbedderInvalidImageError,
    ImageEmbedderTooManyPixelsError,
    ImageEmbedderUnavailableError,
    ImageEmbedding,
)

logger = logging.getLogger(__name__)

# pending の画像がないときに、確かめ直すまでの秒数
IDLE_SECONDS = 3.0

# error_message（25_api_image_search.md の「4.」の表）
IMAGE_EMBEDDER_UNAVAILABLE_MESSAGE = "画像の特徴を作るサービスに接続できません"
INVALID_IMAGE_MESSAGE = "画像として読み込めませんでした"
TOO_MANY_PIXELS_MESSAGE = "画像の画素数が多すぎます（4,000 万画素まで）"
IMAGE_EMBEDDING_FAILED_MESSAGE = "画像の特徴を作れませんでした"


@dataclass(frozen=True)
class _ClaimedImage:
    """処理中にした画像（スレッドの外へ渡すため、必要な値だけを写す）。"""

    id: int
    data: bytes


def reset_processing_images() -> int:
    """processing の画像を pending に戻す（前回、途中で止まった画像をやり直すため）。

    起動したときに1回だけ呼ぶ。戻した画像の数を返す。
    """
    with SessionLocal() as db:
        result = db.execute(
            update(LibraryImage)
            .where(LibraryImage.status == LIBRARY_IMAGE_STATUS_PROCESSING)
            .values(status=LIBRARY_IMAGE_STATUS_PENDING, updated_at=now())
        )
        db.commit()
        return result.rowcount


def _claim_next_image() -> _ClaimedImage | None:
    """pending の画像を ID の古い順に1枚取り出し、processing にする（なければ None）。

    行をロックして取り出す。ほかの処理（削除など）がロックしている行は飛ばす。
    """
    with SessionLocal() as db:
        image = db.scalars(
            select(LibraryImage)
            .options(undefer(LibraryImage.data))
            .where(LibraryImage.status == LIBRARY_IMAGE_STATUS_PENDING)
            .order_by(LibraryImage.id)
            .limit(1)
            .with_for_update(skip_locked=True)
        ).one_or_none()
        if image is None:
            return None
        image.status = LIBRARY_IMAGE_STATUS_PROCESSING
        image.updated_at = now()
        db.commit()
        return _ClaimedImage(id=image.id, data=image.data)


def _lock_processing_image(db: Session, image_id: int) -> LibraryImage | None:
    """画像の行をロックして返す。削除された・processing でないときは None。"""
    image = db.scalars(
        select(LibraryImage).where(LibraryImage.id == image_id).with_for_update()
    ).one_or_none()
    if image is None or image.status != LIBRARY_IMAGE_STATUS_PROCESSING:
        return None
    return image


def _save_ready(image_id: int, embedding: ImageEmbedding) -> bool:
    """大きさ・サムネイル・2つの特徴とモデル名を入れて、ready にする。

    画像が削除されていた・processing でなかったときは、何も保存せずに False を返す。
    """
    with SessionLocal() as db:
        image = _lock_processing_image(db, image_id)
        if image is None:
            return False
        image.width = embedding.width
        image.height = embedding.height
        image.thumbnail = embedding.thumbnail
        image.character_embedding = embedding.character
        image.similar_embedding = embedding.similar
        image.character_model = embedding.character_model
        image.similar_model = embedding.similar_model
        image.status = LIBRARY_IMAGE_STATUS_READY
        image.error_message = None
        image.updated_at = now()
        db.commit()
        return True


def _save_error(image_id: int, message: str) -> bool:
    """error にし、error_message に理由を入れる。

    画像が削除されていた・processing でなかったときは、何もせずに False を返す。
    """
    with SessionLocal() as db:
        image = _lock_processing_image(db, image_id)
        if image is None:
            return False
        image.status = LIBRARY_IMAGE_STATUS_ERROR
        image.error_message = message[:LIBRARY_IMAGE_ERROR_MESSAGE_MAX_LENGTH]
        image.updated_at = now()
        db.commit()
        return True


def _return_to_pending(image_id: int) -> None:
    """processing の画像を pending に戻す（削除された・processing でないときは何もしない）。"""
    with SessionLocal() as db:
        image = _lock_processing_image(db, image_id)
        if image is None:
            return
        image.status = LIBRARY_IMAGE_STATUS_PENDING
        image.updated_at = now()
        db.commit()


async def process_next_image(embedder: ImageEmbedderClient) -> bool:
    """pending の画像を1枚処理する。処理した画像があれば True、なければ False。

    失敗したら画像を error にし、理由を error_message に入れる。
    想定しない例外はログに出す。DB のエラーは呼び出し側（ループ）に投げる。
    """
    claimed = await run_in_threadpool(_claim_next_image)
    if claimed is None:
        return False
    try:
        embedding = await embedder.embed(claimed.data)
    except ImageEmbedderUnavailableError:
        message = IMAGE_EMBEDDER_UNAVAILABLE_MESSAGE
    except ImageEmbedderInvalidImageError:
        message = INVALID_IMAGE_MESSAGE
    except ImageEmbedderTooManyPixelsError:
        message = TOO_MANY_PIXELS_MESSAGE
    except Exception:
        # 想定しない応答・次元の違い・そのほかの例外
        logger.exception("画像（ID %s）の特徴を作るときに、エラーが発生しました", claimed.id)
        message = IMAGE_EMBEDDING_FAILED_MESSAGE
    else:
        try:
            await run_in_threadpool(_save_ready, claimed.id, embedding)
            return True
        except Exception:
            # 保存の段階の DB のエラーなど。processing のまま残さないよう、error にする
            logger.exception("画像（ID %s）の特徴の保存で、エラーが発生しました", claimed.id)
            message = IMAGE_EMBEDDING_FAILED_MESSAGE
    await _record_error(claimed.id, message)
    return True


async def _record_error(image_id: int, message: str) -> None:
    """画像を error にする。

    error にできないとき（DB に一時的に接続できないなど）は、pending に戻して後でやり直す。
    それもできないときは、例外を呼び出し側（ループ）に投げる（画像は processing のまま残り、
    次の起動で pending に戻る）。
    """
    try:
        await run_in_threadpool(_save_error, image_id, message)
    except Exception:
        logger.exception("画像（ID %s）のエラーの記録で、エラーが発生しました", image_id)
        await run_in_threadpool(_return_to_pending, image_id)


async def run_image_embedding_worker(
    embedder: ImageEmbedderClient, idle_seconds: float = IDLE_SECONDS
) -> None:
    """画像の特徴を作る作業者のループ。止める（キャンセルする）まで続ける。

    最初に processing の画像を pending に戻してから、pending の画像を1枚ずつ処理する。
    pending の画像がない・DB のエラーのときは、idle_seconds 秒待ってから確かめ直す。
    """
    reset_done = False
    while True:
        try:
            if not reset_done:
                count = await run_in_threadpool(reset_processing_images)
                reset_done = True
                if count:
                    logger.info("処理中だった画像 %s 枚を、特徴の待ちに戻しました", count)
            processed = await process_next_image(embedder)
        except Exception:
            # DB に接続できないときなど。作業者は止めずに、待ってから続ける
            logger.exception("画像の特徴を作る作業者で、エラーが発生しました")
            processed = False
        if not processed:
            await anyio.sleep(idle_seconds)
