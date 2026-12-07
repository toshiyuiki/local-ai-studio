"""ボイスの生成の作業者（28_api_voice.md の「3.」）。

backend の起動時（app/main.py の lifespan）に asyncio のタスクとして1つだけ始め、終了時に止める。
画像生成・効果音の作業者とは別のタスク。ComfyUI ではなく voice を呼び、1 回の呼び出しで結果が返る。
取り出し・完了と失敗の保存・中断の扱い・ループは、ComfyUI に依存しない共通の処理
（app/services/generation_jobs.py）を使う。

voice には途中で止める API がないため、生成中に取り消されても voice の応答を待ち、保存のときに
取り消されていることを見て結果を捨てる。
テストでは作業者を始めず（VOICE_WORKER_ENABLED=false）、process_next_voice_generation を直接呼ぶ。
"""

import logging
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal

from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.models import VoiceGeneration
from app.services import generation_jobs
from app.services.generation_jobs import GENERATION_TIMEOUT_MESSAGE, IDLE_SECONDS
from app.services.voice_client import (
    VoiceClient,
    VoiceSynthesizeError,
    VoiceSynthesizeParams,
    VoiceSynthesizeResult,
    VoiceTimeoutError,
    VoiceUnavailableError,
)

logger = logging.getLogger(__name__)

# ログに出す生成の呼び方
VOICE_GENERATION_LABEL = "ボイスの生成"

# error_message（28_api_voice.md の「3.」の表。時間切れ・中断は画像生成と同じ文）
VOICE_UNAVAILABLE_MESSAGE = "ボイスのサービスに接続できません"
VOICE_BERT_NOT_FOUND_MESSAGE = "ボイスの BERT のモデルがありません"
VOICE_NOT_FOUND_MESSAGE = "声「{voice}」が見つかりません"
VOICE_STYLE_NOT_FOUND_MESSAGE = "声「{voice}」にスタイル「{style}」がありません"
VOICE_FAILED_MESSAGE = "声を生成できませんでした"


def round_seconds(seconds: float) -> float:
    """長さを小数第 1 位に四捨五入する（08_backend_additions.md の「14.」の②）。

    Python の round は偶数への丸めで、2 進数の誤差も受けるため、人が読む短い表し方（str）から
    Decimal にして四捨五入する（2.25 → 2.3、2.15 → 2.2）。
    """
    return float(Decimal(str(seconds)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def _to_params(generation: VoiceGeneration) -> VoiceSynthesizeParams:
    """生成の行から、voice に送る値を作る。"""
    return VoiceSynthesizeParams(
        text=generation.text,
        voice=generation.voice,
        style=generation.style,
        speed=generation.speed,
        style_weight=generation.style_weight,
        pitch=generation.pitch,
    )


def _store_audio(
    db: Session, generation: VoiceGeneration, result: VoiceSynthesizeResult, saved_at: datetime
) -> None:
    """音・大きさ・長さ（小数第 1 位に四捨五入する）を生成の行に保存する。"""
    generation.audio = result.audio
    generation.audio_size = len(result.audio)
    generation.audio_seconds = round_seconds(result.duration_sec)


def _synthesize_error_message(error: VoiceSynthesizeError, params: VoiceSynthesizeParams) -> str:
    """voice の 400 の code から、error_message を決める。"""
    if error.code == "bert_not_found":
        return VOICE_BERT_NOT_FOUND_MESSAGE
    if error.code == "voice_not_found":
        return VOICE_NOT_FOUND_MESSAGE.format(voice=params.voice)
    if error.code == "style_not_found":
        return VOICE_STYLE_NOT_FOUND_MESSAGE.format(voice=params.voice, style=params.style)
    # synthesis_failed（voice のログに理由が出る）
    logger.warning("voice で声を生成できませんでした：%s", error.message)
    return VOICE_FAILED_MESSAGE


def mark_interrupted_voice_generations() -> int:
    """running のボイスの生成を error（生成が中断されました）にする。起動したときに1回だけ呼ぶ。

    error にした生成の数を返す。
    """
    return generation_jobs.mark_interrupted(VoiceGeneration)


async def process_next_voice_generation(voice: VoiceClient) -> bool:
    """queued のボイスの生成を1件処理する。処理した生成があれば True、なければ False。

    voice で声を作り、まだ running なら音を保存して completed にする（取り消されていたら捨てる）。
    失敗したら error にし、理由を error_message に入れる。想定しない例外はログに出す。
    DB のエラーで error にもできないときは、例外を呼び出し側（ループ）に投げる
    （生成は running のまま残り、次の起動で error になる）。
    """
    claimed = await run_in_threadpool(generation_jobs.claim_next, VoiceGeneration, _to_params)
    if claimed is None:
        return False
    params = claimed.params
    try:
        result = await voice.synthesize(params)
        await run_in_threadpool(
            generation_jobs.save_completed, VoiceGeneration, claimed.id, result, _store_audio
        )
        return True
    except VoiceSynthesizeError as error:
        message = _synthesize_error_message(error, params)
    except VoiceUnavailableError:
        message = VOICE_UNAVAILABLE_MESSAGE
    except VoiceTimeoutError:
        message = GENERATION_TIMEOUT_MESSAGE
    except Exception:
        # voice の想定しない応答・保存の段階の DB のエラーなど
        logger.exception("%s（ID %s）で、エラーが発生しました", VOICE_GENERATION_LABEL, claimed.id)
        message = VOICE_FAILED_MESSAGE
    await run_in_threadpool(generation_jobs.save_error, VoiceGeneration, claimed.id, message)
    return True


async def run_voice_worker(voice: VoiceClient, idle_seconds: float = IDLE_SECONDS) -> None:
    """ボイスの作業者のループ。止める（キャンセルする）まで続ける。

    最初に running の生成を error にしてから、queued の生成を1件ずつ処理する。
    """
    await generation_jobs.run_worker(
        VOICE_GENERATION_LABEL,
        mark_interrupted_voice_generations,
        lambda: process_next_voice_generation(voice),
        idle_seconds,
    )
