"""画像の生成の作業者（23_api_image.md の「5.」）。

backend の起動時（app/main.py の lifespan）に asyncio のタスクとして1つだけ始め、終了時に止める。
queued の生成を ID の古い順に1件ずつ取り出し、ComfyUI に送って、終わったら画像を DB に保存する。

DB の読み書きは、その時だけ新しい DB のセッションを開いてスレッドで実行し、ComfyUI を待つ間は
トランザクションを持たない（04_backend_base.md の「10.」「12.」）。
テストでは作業者を始めず（IMAGE_WORKER_ENABLED=false）、process_next_generation を直接呼ぶ。
"""

import logging
import time
from dataclasses import dataclass

import anyio
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models import GeneratedImage, ImageGeneration
from app.models.image import (
    GENERATION_ERROR_MESSAGE_MAX_LENGTH,
    GENERATION_STATUS_COMPLETED,
    GENERATION_STATUS_ERROR,
    GENERATION_STATUS_QUEUED,
    GENERATION_STATUS_RUNNING,
)
from app.services.auth import now
from app.services.comfyui import ComfyUIClient, ComfyUIUnavailableError
from app.services.image_workflow import (
    PREVIEW_NODE_ID,
    WorkflowLora,
    WorkflowParams,
    build_workflow,
)

logger = logging.getLogger(__name__)

# 生成の結果を確かめる間隔（秒）
POLL_SECONDS = 1.0
# 生成を始めてから、終わるのを待つ上限（秒）
TIMEOUT_SECONDS = 30 * 60
# queued の生成がないときに、確かめ直すまでの秒数
IDLE_SECONDS = 2.0

# error_message（23_api_image.md の「5.」の表）
GENERATION_INTERRUPTED_MESSAGE = "生成が中断されました"
GENERATION_COMFYUI_UNAVAILABLE_MESSAGE = "ComfyUI に接続できません"
GENERATION_MODEL_NOT_FOUND_MESSAGE = "画像生成モデル「{name}」が ComfyUI にありません"
GENERATION_LORA_NOT_FOUND_MESSAGE = "LoRA「{name}」が ComfyUI にありません"
GENERATION_TIMEOUT_MESSAGE = "時間内に生成が終わりませんでした"
GENERATION_FAILED_MESSAGE = "画像を生成できませんでした"


@dataclass(frozen=True)
class _ClaimedGeneration:
    """生成中にした生成（スレッドの外へ渡すため、必要な値だけを写す）。"""

    id: int
    params: WorkflowParams


class _GenerationFailedError(Exception):
    """生成に失敗した（message を error_message に入れる）。"""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def mark_interrupted_generations() -> int:
    """running の生成を error（生成が中断されました）にする。

    前回、途中で止まった生成。待ちに戻すと ComfyUI に残っている同じ生成と二重に動くおそれが
    あるため、やり直さない。起動したときに1回だけ呼ぶ。error にした生成の数を返す。
    """
    with SessionLocal() as db:
        result = db.execute(
            update(ImageGeneration)
            .where(ImageGeneration.status == GENERATION_STATUS_RUNNING)
            .values(
                status=GENERATION_STATUS_ERROR,
                error_message=GENERATION_INTERRUPTED_MESSAGE,
                finished_at=now(),
            )
        )
        db.commit()
        return result.rowcount


def _claim_next_generation() -> _ClaimedGeneration | None:
    """queued の生成を ID の古い順に1件取り出し、running にする（なければ None）。

    行をロックして取り出す。ほかの処理（取り消しなど）がロックしている行は飛ばす。
    """
    with SessionLocal() as db:
        generation = db.scalars(
            select(ImageGeneration)
            .where(ImageGeneration.status == GENERATION_STATUS_QUEUED)
            .order_by(ImageGeneration.id)
            .limit(1)
            .with_for_update(skip_locked=True)
        ).one_or_none()
        if generation is None:
            return None
        generation.status = GENERATION_STATUS_RUNNING
        generation.started_at = now()
        db.commit()
        return _ClaimedGeneration(id=generation.id, params=_workflow_params(generation))


def _workflow_params(generation: ImageGeneration) -> WorkflowParams:
    """生成の行から、ワークフローの設定を作る。"""
    return WorkflowParams(
        model=generation.model_name,
        prompt=generation.prompt,
        negative_prompt=generation.negative_prompt,
        width=generation.width,
        height=generation.height,
        sampler=generation.sampler,
        steps=generation.steps,
        cfg=float(generation.cfg),
        seed=generation.seed,
        batch_size=generation.batch_size,
        loras=tuple(
            WorkflowLora(name=lora["name"], strength=float(lora["strength"]))
            for lora in generation.loras
        ),
    )


def _lock_running_generation(db: Session, generation_id: int) -> ImageGeneration | None:
    """生成の行をロックして返す。running でない（取り消された）ときは None。"""
    generation = db.scalars(
        select(ImageGeneration).where(ImageGeneration.id == generation_id).with_for_update()
    ).one_or_none()
    if generation is None or generation.status != GENERATION_STATUS_RUNNING:
        return None
    return generation


def _save_prompt_id(generation_id: int, prompt_id: str) -> bool:
    """ComfyUI の prompt_id を保存する。生成がまだ running なら True。

    取り消された生成にも保存する（取り消しの API と同時になったときに、どちらかが
    ComfyUI に取り消しを送れるよう、行をロックしてから保存する）。
    """
    with SessionLocal() as db:
        generation = db.scalars(
            select(ImageGeneration).where(ImageGeneration.id == generation_id).with_for_update()
        ).one()
        generation.comfyui_prompt_id = prompt_id
        running = generation.status == GENERATION_STATUS_RUNNING
        db.commit()
        return running


def _is_running(generation_id: int) -> bool:
    """生成がまだ running か（取り消されていないか）。"""
    with SessionLocal() as db:
        status = db.scalar(
            select(ImageGeneration.status).where(ImageGeneration.id == generation_id)
        )
        return status == GENERATION_STATUS_RUNNING


def _save_completed(generation_id: int, images: list[bytes]) -> bool:
    """画像をまとめて保存し、completed にする。

    取り消されていた（running でない）ときは、何も保存せずに False を返す。
    """
    with SessionLocal() as db:
        generation = _lock_running_generation(db, generation_id)
        if generation is None:
            return False
        saved_at = now()
        db.add_all(
            GeneratedImage(
                generation_id=generation_id,
                image_index=index,
                data=data,
                byte_size=len(data),
                created_at=saved_at,
            )
            for index, data in enumerate(images)
        )
        generation.status = GENERATION_STATUS_COMPLETED
        generation.finished_at = saved_at
        db.commit()
        return True


def _save_error(generation_id: int, message: str) -> bool:
    """error にし、error_message に理由を入れる。

    取り消されていた（running でない）ときは、何もせずに False を返す。
    """
    with SessionLocal() as db:
        generation = _lock_running_generation(db, generation_id)
        if generation is None:
            return False
        generation.status = GENERATION_STATUS_ERROR
        generation.error_message = message[:GENERATION_ERROR_MESSAGE_MAX_LENGTH]
        generation.finished_at = now()
        db.commit()
        return True


async def _check_files_exist(comfyui: ComfyUIClient, params: WorkflowParams) -> None:
    """使うモデル・LoRA のファイルが ComfyUI にあるか確かめる。なければ _GenerationFailedError。"""
    if params.model not in await comfyui.list_checkpoints():
        raise _GenerationFailedError(GENERATION_MODEL_NOT_FOUND_MESSAGE.format(name=params.model))
    if not params.loras:
        return
    available = set(await comfyui.list_loras())
    for lora in params.loras:
        if lora.name not in available:
            raise _GenerationFailedError(GENERATION_LORA_NOT_FOUND_MESSAGE.format(name=lora.name))


async def cancel_in_comfyui(comfyui: ComfyUIClient, generation_id: int, prompt_id: str) -> None:
    """ComfyUI に取り消しを送る。失敗してもログに出すだけにする。

    作業者と、取り消しの API（app/api/routes/image_generations.py）の両方で使う。
    """
    try:
        await comfyui.cancel(prompt_id)
    except Exception:
        logger.warning("生成（ID %s）の ComfyUI への取り消しに失敗しました", generation_id)


async def _delete_history(comfyui: ComfyUIClient, generation_id: int, prompt_id: str) -> None:
    """ComfyUI の履歴から消す。失敗しても生成の結果には影響させない（ログに出すだけ）。"""
    try:
        await comfyui.delete_history(prompt_id)
    except Exception:
        logger.warning("生成（ID %s）の ComfyUI の履歴の削除に失敗しました", generation_id)


async def _generate(
    comfyui: ComfyUIClient,
    claimed: _ClaimedGeneration,
    poll_seconds: float,
    deadline: float,
) -> list[bytes] | None:
    """ComfyUI で生成し、画像のバイト列を返す。途中で取り消されたら None。

    失敗したら _GenerationFailedError か、ComfyUI の例外を投げる。
    """
    await _check_files_exist(comfyui, claimed.params)
    prompt_id = await comfyui.queue_prompt(build_workflow(claimed.params))
    try:
        if not await run_in_threadpool(_save_prompt_id, claimed.id, prompt_id):
            # prompt_id を保存する前に取り消された。取り消しの API は ComfyUI に送れていないため、
            # ここで送る
            await cancel_in_comfyui(comfyui, claimed.id, prompt_id)
            return None
        while True:
            result = await comfyui.get_history(prompt_id)
            if result is not None:
                break
            if not await run_in_threadpool(_is_running, claimed.id):
                # 取り消された（ComfyUI への取り消しは、取り消しの API が送る）
                return None
            if time.monotonic() >= deadline:
                raise _GenerationFailedError(GENERATION_TIMEOUT_MESSAGE)
            await anyio.sleep(poll_seconds)
    except Exception:
        # ComfyUI に送ったあとの失敗（時間切れ、結果の確認での接続の切れ・エラー、DB のエラー）。
        # ComfyUI に生成を残すと次の生成が待たされるため、取り消しと履歴の削除を送る
        await cancel_in_comfyui(comfyui, claimed.id, prompt_id)
        await _delete_history(comfyui, claimed.id, prompt_id)
        raise
    try:
        refs = result.images.get(PREVIEW_NODE_ID, [])
        if not result.succeeded or not refs:
            raise _GenerationFailedError(GENERATION_FAILED_MESSAGE)
        return [await comfyui.get_image(ref) for ref in refs]
    finally:
        await _delete_history(comfyui, claimed.id, prompt_id)


async def process_next_generation(
    comfyui: ComfyUIClient,
    poll_seconds: float = POLL_SECONDS,
    timeout_seconds: float = TIMEOUT_SECONDS,
) -> bool:
    """queued の生成を1件処理する。処理した生成があれば True、なければ False。

    poll_seconds 秒ごとに結果を確かめ、生成を始めてから timeout_seconds 秒たっても終わらなければ
    ComfyUI に取り消しを送って error にする。途中で取り消されたら、待つのをやめ、画像は保存しない。
    失敗したら生成を error にし、理由を error_message に入れる。想定しない例外はログに出す。
    DB のエラーで error にもできないときは、例外を呼び出し側（ループ）に投げる
    （生成は running のまま残り、次の起動で error になる）。
    """
    claimed = await run_in_threadpool(_claim_next_generation)
    if claimed is None:
        return False
    deadline = time.monotonic() + timeout_seconds
    try:
        images = await _generate(comfyui, claimed, poll_seconds, deadline)
        if images is not None:
            await run_in_threadpool(_save_completed, claimed.id, images)
        return True
    except _GenerationFailedError as error:
        message = error.message
    except ComfyUIUnavailableError:
        message = GENERATION_COMFYUI_UNAVAILABLE_MESSAGE
    except Exception:
        # ComfyUI のエラーの応答・想定しない応答・保存の段階の DB のエラーなど
        logger.exception("生成（ID %s）で、エラーが発生しました", claimed.id)
        message = GENERATION_FAILED_MESSAGE
    await run_in_threadpool(_save_error, claimed.id, message)
    return True


async def run_image_worker(
    comfyui: ComfyUIClient,
    poll_seconds: float = POLL_SECONDS,
    timeout_seconds: float = TIMEOUT_SECONDS,
    idle_seconds: float = IDLE_SECONDS,
) -> None:
    """生成の作業者のループ。止める（キャンセルする）まで続ける。

    最初に running の生成を error にしてから、queued の生成を1件ずつ処理する。
    queued の生成がない・DB のエラーのときは、idle_seconds 秒待ってから確かめ直す。
    """
    reset_done = False
    while True:
        try:
            if not reset_done:
                count = await run_in_threadpool(mark_interrupted_generations)
                reset_done = True
                if count:
                    logger.info("生成中だった生成 %s 件を、中断として error にしました", count)
            processed = await process_next_generation(comfyui, poll_seconds, timeout_seconds)
        except Exception:
            # DB に接続できないときなど。作業者は止めずに、待ってから続ける
            logger.exception("生成の作業者で、エラーが発生しました")
            processed = False
        if not processed:
            await anyio.sleep(idle_seconds)
