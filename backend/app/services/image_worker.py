"""画像の生成の作業者（23_api_image.md の「5.」）。

backend の起動時（app/main.py の lifespan）に asyncio のタスクとして1つだけ始め、終了時に止める。
queued の生成を ID の古い順に1件ずつ取り出し、ComfyUI に送って、終わったら画像を DB に保存する。
取り出し・ComfyUI に送って待つ・取り消し・失敗の保存は、効果音と共通
（app/services/comfyui_jobs.py。ComfyUI に依存しない部分は app/services/generation_jobs.py）。
ここでは、画像生成に固有の部分（ワークフロー、モデル・LoRA の確認、画像の取り出しと保存）を決める。

テストでは作業者を始めず（IMAGE_WORKER_ENABLED=false）、process_next_generation を直接呼ぶ。
"""

from datetime import datetime

from sqlalchemy.orm import Session

from app.models import GeneratedImage, ImageGeneration
from app.services import comfyui_jobs, generation_jobs
from app.services.comfyui import ComfyUIClient, ComfyUIPromptResult
from app.services.comfyui_jobs import (
    POLL_SECONDS,
    TIMEOUT_SECONDS,
    GenerationFailedError,
    GenerationKind,
)
from app.services.generation_jobs import IDLE_SECONDS
from app.services.image_workflow import (
    PREVIEW_NODE_ID,
    WorkflowLora,
    WorkflowParams,
    build_workflow,
)

# error_message（23_api_image.md の「5.」の表）。
# 効果音と同じものは comfyui_jobs・generation_jobs にある
GENERATION_MODEL_NOT_FOUND_MESSAGE = "画像生成モデル「{name}」が ComfyUI にありません"
GENERATION_LORA_NOT_FOUND_MESSAGE = "LoRA「{name}」が ComfyUI にありません"
GENERATION_FAILED_MESSAGE = "画像を生成できませんでした"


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


async def _check_files_exist(comfyui: ComfyUIClient, params: WorkflowParams) -> None:
    """使うモデル・LoRA のファイルが ComfyUI にあるか確かめる。なければ GenerationFailedError。"""
    if params.model not in await comfyui.list_checkpoints():
        raise GenerationFailedError(GENERATION_MODEL_NOT_FOUND_MESSAGE.format(name=params.model))
    if not params.loras:
        return
    available = set(await comfyui.list_loras())
    for lora in params.loras:
        if lora.name not in available:
            raise GenerationFailedError(GENERATION_LORA_NOT_FOUND_MESSAGE.format(name=lora.name))


async def _fetch_images(comfyui: ComfyUIClient, result: ComfyUIPromptResult) -> list[bytes]:
    """PreviewImage のノードが出力した画像を取り出す。画像がなければ GenerationFailedError。"""
    refs = result.images.get(PREVIEW_NODE_ID, [])
    if not refs:
        raise GenerationFailedError(GENERATION_FAILED_MESSAGE)
    return [await comfyui.get_image(ref) for ref in refs]


def _store_images(
    db: Session, generation: ImageGeneration, images: list[bytes], saved_at: datetime
) -> None:
    """画像をまとめて保存する。"""
    db.add_all(
        GeneratedImage(
            generation_id=generation.id,
            image_index=index,
            data=data,
            byte_size=len(data),
            created_at=saved_at,
        )
        for index, data in enumerate(images)
    )


IMAGE_GENERATION_KIND: GenerationKind[WorkflowParams, list[bytes]] = GenerationKind(
    table=ImageGeneration,
    label="生成",
    failed_message=GENERATION_FAILED_MESSAGE,
    to_params=_workflow_params,
    check_files=_check_files_exist,
    build_workflow=build_workflow,
    fetch_outputs=_fetch_images,
    store_outputs=_store_images,
)


def mark_interrupted_generations() -> int:
    """running の生成を error（生成が中断されました）にする。起動したときに1回だけ呼ぶ。

    error にした生成の数を返す（generation_jobs.mark_interrupted）。
    """
    return generation_jobs.mark_interrupted(ImageGeneration)


async def process_next_generation(
    comfyui: ComfyUIClient,
    poll_seconds: float = POLL_SECONDS,
    timeout_seconds: float = TIMEOUT_SECONDS,
) -> bool:
    """queued の生成を1件処理する。処理した生成があれば True、なければ False。

    動きは comfyui_jobs.process_next を参照。
    """
    return await comfyui_jobs.process_next(
        comfyui, IMAGE_GENERATION_KIND, poll_seconds, timeout_seconds
    )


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
    await generation_jobs.run_worker(
        IMAGE_GENERATION_KIND.label,
        mark_interrupted_generations,
        lambda: process_next_generation(comfyui, poll_seconds, timeout_seconds),
        idle_seconds,
    )
