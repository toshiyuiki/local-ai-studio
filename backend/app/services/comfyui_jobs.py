"""ComfyUI で生成する作業者の共通の処理（画像生成・効果音。23_api_image.md の「5.」、
27_api_sound.md の「4.」）。

作業者ごとに違う部分（生成のテーブル、ワークフロー、使うファイルの確認、出力の取り出しと保存、
失敗の文）は GenerationKind で受け取る。2 つの生成のテーブルは、状態・prompt_id・日時の列が
同じ形のため、どちらのテーブルも同じ処理で扱う。
ComfyUI に依存しない部分（取り出し・完了と失敗の保存・中断の保存・ループ）は
app/services/generation_jobs.py にあり、ボイスの作業者も使う（refactor/11 で分けた）。

DB の読み書きは、その時だけ新しい DB のセッションを開いてスレッドで実行し、ComfyUI を待つ間は
トランザクションを持たない（08_backend_additions.md の「2.」「4.」）。
"""

import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import anyio
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models import ImageGeneration, SoundGeneration
from app.models.generation import GENERATION_STATUS_RUNNING
from app.services.comfyui import ComfyUIClient, ComfyUIPromptResult, ComfyUIUnavailableError
from app.services.generation_jobs import (
    GENERATION_TIMEOUT_MESSAGE,
    ClaimedGeneration,
    claim_next,
    save_completed,
    save_error,
)

logger = logging.getLogger(__name__)

# 生成の結果を確かめる間隔（秒）
POLL_SECONDS = 1.0
# 生成を始めてから、終わるのを待つ上限（秒）
TIMEOUT_SECONDS = 30 * 60

# error_message（画像生成と効果音で同じもの。23_api_image.md・27_api_sound.md の「5.」「4.」の表。
# 中断・時間切れの文は app/services/generation_jobs.py）
GENERATION_COMFYUI_UNAVAILABLE_MESSAGE = "ComfyUI に接続できません"

# ComfyUI で生成するテーブル（画像生成・効果音）。ボイスのテーブルには comfyui_prompt_id がない
ComfyUIGenerationTable = type[ImageGeneration] | type[SoundGeneration]


class GenerationFailedError(Exception):
    """生成に失敗した（message を error_message に入れる）。"""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


@dataclass(frozen=True)
class GenerationKind[P, R]:
    """作業者ごとに違う部分。P はワークフローの設定、R は ComfyUI から取り出した出力。"""

    table: ComfyUIGenerationTable
    # ログに出す生成の呼び方（「生成」「効果音の生成」）
    label: str
    # そのほかの失敗のときの error_message
    failed_message: str
    # 生成の行から、ワークフローの設定を作る（取り出したときに、DB のセッションの中で呼ぶ）
    to_params: Callable[[Any], P]
    # 使うファイルが ComfyUI にあるか確かめる。なければ GenerationFailedError
    check_files: Callable[[ComfyUIClient, P], Awaitable[None]]
    build_workflow: Callable[[P], dict[str, Any]]
    # 終わった生成の結果から、出力を ComfyUI から取り出す。出力がなければ GenerationFailedError
    fetch_outputs: Callable[[ComfyUIClient, ComfyUIPromptResult], Awaitable[R]]
    # 出力を DB に保存する（ロックした running の生成の行と、保存の日時を受け取る。
    # 状態を completed にするのは呼び出し側）
    store_outputs: Callable[[Session, Any, R, datetime], None]


def _save_prompt_id(table: ComfyUIGenerationTable, generation_id: int, prompt_id: str) -> bool:
    """ComfyUI の prompt_id を保存する。生成がまだ running なら True。

    取り消された生成にも保存する（取り消しの API と同時になったときに、どちらかが
    ComfyUI に取り消しを送れるよう、行をロックしてから保存する）。
    """
    with SessionLocal() as db:
        generation = db.scalars(
            select(table).where(table.id == generation_id).with_for_update()
        ).one()
        generation.comfyui_prompt_id = prompt_id
        running = generation.status == GENERATION_STATUS_RUNNING
        db.commit()
        return running


def _is_running(table: ComfyUIGenerationTable, generation_id: int) -> bool:
    """生成がまだ running か（取り消されていないか）。"""
    with SessionLocal() as db:
        status = db.scalar(select(table.status).where(table.id == generation_id))
        return status == GENERATION_STATUS_RUNNING


async def cancel_in_comfyui(
    comfyui: ComfyUIClient, generation_id: int, prompt_id: str, label: str = "生成"
) -> None:
    """ComfyUI に取り消しを送る。失敗してもログに出すだけにする。

    作業者と、取り消しの API（画像生成・効果音）の両方で使う。label はログに出す生成の呼び方。
    """
    try:
        await comfyui.cancel(prompt_id)
    except Exception:
        logger.warning("%s（ID %s）の ComfyUI への取り消しに失敗しました", label, generation_id)


async def _delete_history(
    comfyui: ComfyUIClient, generation_id: int, prompt_id: str, label: str
) -> None:
    """ComfyUI の履歴から消す。失敗しても生成の結果には影響させない（ログに出すだけ）。"""
    try:
        await comfyui.delete_history(prompt_id)
    except Exception:
        logger.warning("%s（ID %s）の ComfyUI の履歴の削除に失敗しました", label, generation_id)


async def _generate[P, R](
    comfyui: ComfyUIClient,
    kind: GenerationKind[P, R],
    claimed: ClaimedGeneration[P],
    poll_seconds: float,
    deadline: float,
) -> R | None:
    """ComfyUI で生成し、出力を返す。途中で取り消されたら None。

    失敗したら GenerationFailedError か、ComfyUI の例外を投げる。
    """
    await kind.check_files(comfyui, claimed.params)
    prompt_id = await comfyui.queue_prompt(kind.build_workflow(claimed.params))
    try:
        if not await run_in_threadpool(_save_prompt_id, kind.table, claimed.id, prompt_id):
            # prompt_id を保存する前に取り消された。取り消しの API は ComfyUI に送れていないため、
            # ここで送る
            await cancel_in_comfyui(comfyui, claimed.id, prompt_id, kind.label)
            return None
        while True:
            result = await comfyui.get_history(prompt_id)
            if result is not None:
                break
            if not await run_in_threadpool(_is_running, kind.table, claimed.id):
                # 取り消された（ComfyUI への取り消しは、取り消しの API が送る）
                return None
            if time.monotonic() >= deadline:
                raise GenerationFailedError(GENERATION_TIMEOUT_MESSAGE)
            await anyio.sleep(poll_seconds)
    except Exception:
        # ComfyUI に送ったあとの失敗（時間切れ、結果の確認での接続の切れ・エラー、DB のエラー）。
        # ComfyUI に生成を残すと次の生成が待たされるため、取り消しと履歴の削除を送る
        await cancel_in_comfyui(comfyui, claimed.id, prompt_id, kind.label)
        await _delete_history(comfyui, claimed.id, prompt_id, kind.label)
        raise
    try:
        if not result.succeeded:
            raise GenerationFailedError(kind.failed_message)
        return await kind.fetch_outputs(comfyui, result)
    finally:
        await _delete_history(comfyui, claimed.id, prompt_id, kind.label)


async def process_next(
    comfyui: ComfyUIClient,
    kind: GenerationKind[Any, Any],
    poll_seconds: float = POLL_SECONDS,
    timeout_seconds: float = TIMEOUT_SECONDS,
) -> bool:
    """queued の生成を1件処理する。処理した生成があれば True、なければ False。

    poll_seconds 秒ごとに結果を確かめ、生成を始めてから timeout_seconds 秒たっても終わらなければ
    ComfyUI に取り消しを送って error にする。途中で取り消されたら、待つのをやめ、出力は保存しない。
    失敗したら生成を error にし、理由を error_message に入れる。想定しない例外はログに出す。
    DB のエラーで error にもできないときは、例外を呼び出し側（ループ）に投げる
    （生成は running のまま残り、次の起動で error になる）。
    """
    claimed = await run_in_threadpool(claim_next, kind.table, kind.to_params)
    if claimed is None:
        return False
    deadline = time.monotonic() + timeout_seconds
    try:
        outputs = await _generate(comfyui, kind, claimed, poll_seconds, deadline)
        if outputs is not None:
            await run_in_threadpool(
                save_completed, kind.table, claimed.id, outputs, kind.store_outputs
            )
        return True
    except GenerationFailedError as error:
        message = error.message
    except ComfyUIUnavailableError:
        message = GENERATION_COMFYUI_UNAVAILABLE_MESSAGE
    except Exception:
        # ComfyUI のエラーの応答・想定しない応答・保存の段階の DB のエラーなど
        logger.exception("%s（ID %s）で、エラーが発生しました", kind.label, claimed.id)
        message = kind.failed_message
    await run_in_threadpool(save_error, kind.table, claimed.id, message)
    return True
