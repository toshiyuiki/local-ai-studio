"""効果音の生成の作業者（27_api_sound.md の「4.」）。

backend の起動時（app/main.py の lifespan）に asyncio のタスクとして1つだけ始め、終了時に止める。
画像生成の作業者とは別のタスクで、同じ流れで動く（取り出し・ComfyUI に送って待つ・取り消し・
失敗の保存は app/services/comfyui_jobs.py と app/services/generation_jobs.py）。
ここでは、効果音に固有の部分（ワークフロー、モデルのファイルの確認、音の取り出しと保存）を決める。

モデルのファイル名は設定値（SOUND_MODEL・SOUND_TEXT_ENCODER）から、取り出したときに読む。
テストでは作業者を始めず（SOUND_WORKER_ENABLED=false）、process_next_sound_generation を直接呼ぶ。
"""

from datetime import datetime

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import SoundGeneration
from app.services import comfyui_jobs, generation_jobs
from app.services.comfyui import ComfyUIClient, ComfyUIPromptResult
from app.services.comfyui_jobs import (
    POLL_SECONDS,
    TIMEOUT_SECONDS,
    GenerationFailedError,
    GenerationKind,
)
from app.services.generation_jobs import IDLE_SECONDS
from app.services.sound_workflow import (
    PREVIEW_NODE_ID,
    SoundWorkflowParams,
    build_sound_workflow,
)

# error_message（27_api_sound.md の「4.」の表）。
# 画像生成と同じものは comfyui_jobs・generation_jobs にある
SOUND_MODEL_NOT_FOUND_MESSAGE = "効果音のモデル「{name}」が ComfyUI にありません"
SOUND_FAILED_MESSAGE = "効果音を生成できませんでした"


def _workflow_params(generation: SoundGeneration) -> SoundWorkflowParams:
    """生成の行と設定値から、ワークフローの設定を作る。"""
    settings = get_settings()
    return SoundWorkflowParams(
        model=settings.sound_model,
        text_encoder=settings.sound_text_encoder,
        prompt=generation.prompt,
        negative_prompt=generation.negative_prompt,
        seconds=generation.seconds,
        steps=generation.steps,
        seed=generation.seed,
    )


async def _check_files_exist(comfyui: ComfyUIClient, params: SoundWorkflowParams) -> None:
    """効果音のモデルと文章の読み取りのモデルのファイルが ComfyUI にあるか確かめる。

    なければ GenerationFailedError。
    """
    if params.model not in await comfyui.list_checkpoints():
        raise GenerationFailedError(SOUND_MODEL_NOT_FOUND_MESSAGE.format(name=params.model))
    if params.text_encoder not in await comfyui.list_text_encoders():
        raise GenerationFailedError(SOUND_MODEL_NOT_FOUND_MESSAGE.format(name=params.text_encoder))


async def _fetch_audio(comfyui: ComfyUIClient, result: ComfyUIPromptResult) -> bytes:
    """PreviewAudio のノードが出力した音（1 つ）を取り出す。音がなければ GenerationFailedError。"""
    refs = result.audio.get(PREVIEW_NODE_ID, [])
    if not refs:
        raise GenerationFailedError(SOUND_FAILED_MESSAGE)
    return await comfyui.get_audio(refs[0])


def _store_audio(
    db: Session, generation: SoundGeneration, audio: bytes, saved_at: datetime
) -> None:
    """音と大きさを生成の行に保存する。"""
    generation.audio = audio
    generation.audio_size = len(audio)


SOUND_GENERATION_KIND: GenerationKind[SoundWorkflowParams, bytes] = GenerationKind(
    table=SoundGeneration,
    label="効果音の生成",
    failed_message=SOUND_FAILED_MESSAGE,
    to_params=_workflow_params,
    check_files=_check_files_exist,
    build_workflow=build_sound_workflow,
    fetch_outputs=_fetch_audio,
    store_outputs=_store_audio,
)


def mark_interrupted_sound_generations() -> int:
    """running の効果音の生成を error（生成が中断されました）にする。起動したときに1回だけ呼ぶ。

    error にした生成の数を返す。
    """
    return generation_jobs.mark_interrupted(SoundGeneration)


async def process_next_sound_generation(
    comfyui: ComfyUIClient,
    poll_seconds: float = POLL_SECONDS,
    timeout_seconds: float = TIMEOUT_SECONDS,
) -> bool:
    """queued の効果音の生成を1件処理する。処理した生成があれば True、なければ False。

    動きは comfyui_jobs.process_next を参照。
    """
    return await comfyui_jobs.process_next(
        comfyui, SOUND_GENERATION_KIND, poll_seconds, timeout_seconds
    )


async def run_sound_worker(
    comfyui: ComfyUIClient,
    poll_seconds: float = POLL_SECONDS,
    timeout_seconds: float = TIMEOUT_SECONDS,
    idle_seconds: float = IDLE_SECONDS,
) -> None:
    """効果音の作業者のループ。止める（キャンセルする）まで続ける。

    最初に running の生成を error にしてから、queued の生成を1件ずつ処理する。
    """
    await generation_jobs.run_worker(
        SOUND_GENERATION_KIND.label,
        mark_interrupted_sound_generations,
        lambda: process_next_sound_generation(comfyui, poll_seconds, timeout_seconds),
        idle_seconds,
    )
