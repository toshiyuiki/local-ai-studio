"""文書の埋め込みと画像の特徴の作業者で共通の、状態の扱い（08_backend_additions.md の「13.」の②）。

pending の行の取り出し、processing の行のロック、error にする・pending に戻す処理、
processing を pending に戻す処理（起動したとき）を置く。外部サービスを呼んで結果を保存する処理と、
エラーの文言の決め方は、各作業者（embedding_worker.py・image_embedding_worker.py）に残す。
文書と画像のテーブルは、状態・日時・error_message の列が同じ形のため、どちらも同じ処理で扱う。
画像生成・効果音・ボイスの作業者の generation_jobs.py と同じ考え方。

DB の読み書きは、その時だけ新しい DB のセッションを開く（スレッドで呼ぶ）。
各関数は、作業者ごとに違うもの（ProcessingKind）を受け取る。
"""

import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import Any

from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models import Document, LibraryImage
from app.models.image_library import (
    LIBRARY_IMAGE_STATUS_ERROR,
    LIBRARY_IMAGE_STATUS_PENDING,
    LIBRARY_IMAGE_STATUS_PROCESSING,
)
from app.models.knowledge import (
    DOCUMENT_STATUS_ERROR,
    DOCUMENT_STATUS_PENDING,
    DOCUMENT_STATUS_PROCESSING,
)
from app.services.auth import now

# 状態の値（文書と画像で同じ）
STATUS_PENDING = DOCUMENT_STATUS_PENDING
STATUS_PROCESSING = DOCUMENT_STATUS_PROCESSING
STATUS_ERROR = DOCUMENT_STATUS_ERROR
_IMAGE_STATUSES = (
    LIBRARY_IMAGE_STATUS_PENDING,
    LIBRARY_IMAGE_STATUS_PROCESSING,
    LIBRARY_IMAGE_STATUS_ERROR,
)
assert _IMAGE_STATUSES == (STATUS_PENDING, STATUS_PROCESSING, STATUS_ERROR)

# 状態を持つテーブル（文書・ライブラリの画像）
ProcessingTable = type[Document] | type[LibraryImage]
ProcessingRow = Document | LibraryImage


@dataclass(frozen=True)
class ProcessingKind[C]:
    """作業者ごとに違うもの。C は取り出した行から作る値（スレッドの外へ渡す）。"""

    table: ProcessingTable
    # error_message の長さの上限（列の長さ）
    error_message_max_length: int
    # 取り出した行から、作業者が使う値を作る
    to_claimed: Callable[[Any], C]
    # 取り出すときに足す読み込みの指定（画像は undefer(LibraryImage.data)）
    claim_options: Sequence[Any] = field(default_factory=tuple)


def reset_processing(kind: ProcessingKind[Any]) -> int:
    """processing の行を pending に戻す（前回、途中で止まった行をやり直すため）。戻した数を返す。"""
    table = kind.table
    with SessionLocal() as db:
        result = db.execute(
            update(table)
            .where(table.status == STATUS_PROCESSING)
            .values(status=STATUS_PENDING, updated_at=now())
        )
        db.commit()
        return result.rowcount


def claim_next[C](kind: ProcessingKind[C]) -> C | None:
    """pending の行を ID の古い順に1件取り出し、processing にする（なければ None）。

    行をロックして取り出す。ほかの処理（削除など）がロックしている行は飛ばす。
    """
    table = kind.table
    with SessionLocal() as db:
        row = db.scalars(
            select(table)
            .options(*kind.claim_options)
            .where(table.status == STATUS_PENDING)
            .order_by(table.id)
            .limit(1)
            .with_for_update(skip_locked=True)
        ).one_or_none()
        if row is None:
            return None
        row.status = STATUS_PROCESSING
        row.updated_at = now()
        db.commit()
        return kind.to_claimed(row)


def lock_processing(db: Session, kind: ProcessingKind[Any], row_id: int) -> Any:
    """行をロックして返す。削除された・processing でないときは None。"""
    table = kind.table
    row = db.scalars(select(table).where(table.id == row_id).with_for_update()).one_or_none()
    if row is None or row.status != STATUS_PROCESSING:
        return None
    return row


def save_error(kind: ProcessingKind[Any], row_id: int, message: str) -> bool:
    """error にし、error_message に理由（kind.error_message_max_length 文字まで）を入れる。

    行が削除されていた・processing でなかったときは、何もせずに False を返す。
    """
    with SessionLocal() as db:
        row = lock_processing(db, kind, row_id)
        if row is None:
            return False
        row.status = STATUS_ERROR
        row.error_message = message[: kind.error_message_max_length]
        row.updated_at = now()
        db.commit()
        return True


def return_to_pending(kind: ProcessingKind[Any], row_id: int) -> None:
    """processing の行を pending に戻す（削除された・processing でないときは何もしない）。"""
    with SessionLocal() as db:
        row = lock_processing(db, kind, row_id)
        if row is None:
            return
        row.status = STATUS_PENDING
        row.updated_at = now()
        db.commit()


async def record_error(
    row_id: int,
    message: str,
    *,
    save_row_error: Callable[[int, str], bool],
    return_row_to_pending: Callable[[int], None],
    logger: logging.Logger,
    label: str,
) -> None:
    """行を error にする。

    error にできないとき（DB に一時的に接続できないなど）は、pending に戻して後でやり直す。
    それもできないときは、例外を呼び出し側（ループ）に投げる（行は processing のまま残り、
    次の起動で pending に戻る）。save_row_error・return_row_to_pending は、各作業者のモジュールの
    関数（_save_error・_return_to_pending）を渡す（テストが作業者のモジュールの関数を
    差し替えるため。このモジュールの save_error・return_to_pending と名前が重ならないよう、
    引数の名前を変えている）。
    label はログに出す呼び方（文書・画像）。
    """
    try:
        await run_in_threadpool(save_row_error, row_id, message)
    except Exception:
        logger.exception("%s（ID %s）のエラーの記録で、エラーが発生しました", label, row_id)
        await run_in_threadpool(return_row_to_pending, row_id)
