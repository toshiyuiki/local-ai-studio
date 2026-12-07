"""生成の作業者で共通の、ComfyUI に依存しない処理（画像生成・効果音・ボイス。
23_api_image.md の「5.」、27_api_sound.md の「4.」、28_api_voice.md の「3.」）。

queued の生成の取り出し、完了と失敗の保存、中断の保存（起動したとき）、作業者のループを置く。
生成のテーブルと、生成の行から作業者が使う値の作り方・出力の保存の仕方は、引数で受け取る。
3 つの生成のテーブルは、状態・日時・error_message の列が同じ形のため、どれも同じ処理で扱う。
ComfyUI に送って待つ・取り消し・後片付けは app/services/comfyui_jobs.py（画像生成・効果音だけ）。
refactor/11 で app/services/comfyui_jobs.py から分けた。

DB の読み書きは、その時だけ新しい DB のセッションを開いてスレッドで実行し、生成を待つ間は
トランザクションを持たない（08_backend_additions.md の「2.」「4.」）。
"""

import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import anyio
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models import ImageGeneration, SoundGeneration, VoiceGeneration
from app.models.generation import (
    GENERATION_ERROR_MESSAGE_MAX_LENGTH,
    GENERATION_STATUS_COMPLETED,
    GENERATION_STATUS_ERROR,
    GENERATION_STATUS_QUEUED,
    GENERATION_STATUS_RUNNING,
)
from app.services.auth import now

logger = logging.getLogger(__name__)

# queued の生成がないときに、確かめ直すまでの秒数
IDLE_SECONDS = 2.0

# error_message（画像生成・効果音・ボイスで同じもの。23_api_image.md・27_api_sound.md の
# 「5.」「4.」、28_api_voice.md の「3.」の表）
GENERATION_INTERRUPTED_MESSAGE = "生成が中断されました"
GENERATION_TIMEOUT_MESSAGE = "時間内に生成が終わりませんでした"

# 生成のテーブル（画像生成・効果音・ボイス）
GenerationTable = type[ImageGeneration] | type[SoundGeneration] | type[VoiceGeneration]
GenerationRow = ImageGeneration | SoundGeneration | VoiceGeneration


@dataclass(frozen=True)
class ClaimedGeneration[P]:
    """生成中にした生成（スレッドの外へ渡すため、必要な値だけを写す）。"""

    id: int
    params: P


def mark_interrupted(table: GenerationTable) -> int:
    """running の生成を error（生成が中断されました）にする。

    前回、途中で止まった生成。待ちに戻すと ComfyUI に残っている同じ生成と二重に動くおそれが
    あるため、やり直さない。起動したときに1回だけ呼ぶ。error にした生成の数を返す。
    """
    with SessionLocal() as db:
        result = db.execute(
            update(table)
            .where(table.status == GENERATION_STATUS_RUNNING)
            .values(
                status=GENERATION_STATUS_ERROR,
                error_message=GENERATION_INTERRUPTED_MESSAGE,
                finished_at=now(),
            )
        )
        db.commit()
        return result.rowcount


def claim_next[P](
    table: GenerationTable, to_params: Callable[[Any], P]
) -> ClaimedGeneration[P] | None:
    """queued の生成を ID の古い順に1件取り出し、running にする（なければ None）。

    行をロックして取り出す。ほかの処理（取り消しなど）がロックしている行は飛ばす。
    to_params は、生成の行から作業者が使う値を作る（DB のセッションの中で呼ぶ）。
    """
    with SessionLocal() as db:
        generation = db.scalars(
            select(table)
            .where(table.status == GENERATION_STATUS_QUEUED)
            .order_by(table.id)
            .limit(1)
            .with_for_update(skip_locked=True)
        ).one_or_none()
        if generation is None:
            return None
        generation.status = GENERATION_STATUS_RUNNING
        generation.started_at = now()
        db.commit()
        return ClaimedGeneration(id=generation.id, params=to_params(generation))


def _lock_running(db: Session, table: GenerationTable, generation_id: int) -> GenerationRow | None:
    """生成の行をロックして返す。running でない（取り消された）ときは None。"""
    generation = db.scalars(
        select(table).where(table.id == generation_id).with_for_update()
    ).one_or_none()
    if generation is None or generation.status != GENERATION_STATUS_RUNNING:
        return None
    return generation


def save_completed[R](
    table: GenerationTable,
    generation_id: int,
    outputs: R,
    store_outputs: Callable[[Session, Any, R, datetime], None],
) -> bool:
    """出力を保存し、completed にする。store_outputs が出力を生成の行に保存する。

    取り消されていた（running でない）ときは、何も保存せずに False を返す。
    """
    with SessionLocal() as db:
        generation = _lock_running(db, table, generation_id)
        if generation is None:
            return False
        saved_at = now()
        store_outputs(db, generation, outputs, saved_at)
        generation.status = GENERATION_STATUS_COMPLETED
        generation.finished_at = saved_at
        db.commit()
        return True


def save_error(table: GenerationTable, generation_id: int, message: str) -> bool:
    """error にし、error_message に理由を入れる。

    取り消されていた（running でない）ときは、何もせずに False を返す。
    """
    with SessionLocal() as db:
        generation = _lock_running(db, table, generation_id)
        if generation is None:
            return False
        generation.status = GENERATION_STATUS_ERROR
        generation.error_message = message[:GENERATION_ERROR_MESSAGE_MAX_LENGTH]
        generation.finished_at = now()
        db.commit()
        return True


async def run_worker(
    label: str,
    reset: Callable[[], int],
    process: Callable[[], Awaitable[bool]],
    idle_seconds: float = IDLE_SECONDS,
) -> None:
    """生成の作業者のループ。止める（キャンセルする）まで続ける。

    最初に reset（running の生成を error にする）を呼んでから、process（queued の生成を1件処理する）
    を繰り返す。queued の生成がない・DB のエラーのときは、idle_seconds 秒待ってから確かめ直す。
    label はログに出す生成の呼び方。
    """
    reset_done = False
    while True:
        try:
            if not reset_done:
                count = await run_in_threadpool(reset)
                reset_done = True
                if count:
                    logger.info("生成中だった%s %s 件を、中断として error にしました", label, count)
            processed = await process()
        except Exception:
            # DB に接続できないときなど。作業者は止めずに、待ってから続ける
            logger.exception("%sの作業者で、エラーが発生しました", label)
            processed = False
        if not processed:
            await anyio.sleep(idle_seconds)
