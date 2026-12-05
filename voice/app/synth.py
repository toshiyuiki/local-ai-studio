"""声の生成と FLAC への変換。28_api_voice.md の「2.」の `POST /synthesize`。

BERT と声は、最初に使うときに読み込み、メモリに残す（手放さない）。
生成の部分（Style-Bert-VITS2）は Engine にまとめ、テストでは偽物に差し替える。
"""

import io
import logging
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import numpy as np
import soundfile as sf

from app.config import Settings
from app.voices import Voice, find_voice

logger = logging.getLogger("uvicorn.error")


class SynthError(Exception):
    """生成できなかった理由。API は 400 の {"code", "message"} にする。"""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class SynthParams:
    text: str
    voice: str
    style: str
    speed: float
    style_weight: float
    pitch: float


@dataclass(frozen=True)
class SynthResult:
    flac: bytes
    sample_rate: int
    duration_sec: float
    elapsed_ms: int


class Engine(Protocol):
    """生成の部分。本物は StyleBertVits2Engine、テストでは偽物を使う。"""

    def load_bert(self, bert_dir: Path) -> None: ...

    def load_voice(self, voice: Voice) -> Any: ...

    def infer(
        self,
        model: Any,
        *,
        text: str,
        speaker_id: int,
        style: str,
        style_weight: float,
        length: float,
        pitch_scale: float,
    ) -> tuple[int, np.ndarray]: ...


class StyleBertVits2Engine:
    """Style-Bert-VITS2 のライブラリ版。import は最初に使うときに行う
    （ボイスを使わない間は、PyTorch などを読み込まずにメモリを使わないため）。"""

    def __init__(self, torch_num_threads: int) -> None:
        self._torch_num_threads = torch_num_threads

    def load_bert(self, bert_dir: Path) -> None:
        import torch
        from style_bert_vits2.constants import Languages
        from style_bert_vits2.nlp import bert_models

        if self._torch_num_threads > 0:
            torch.set_num_threads(self._torch_num_threads)
        bert_models.load_model(Languages.JP, str(bert_dir))
        bert_models.load_tokenizer(Languages.JP, str(bert_dir))

    def load_voice(self, voice: Voice) -> Any:
        from style_bert_vits2.tts_model import TTSModel

        model = TTSModel(
            model_path=voice.model_path,
            config_path=voice.config_path,
            style_vec_path=voice.style_vec_path,
            device="cpu",
        )
        model.load()
        return model

    def infer(
        self,
        model: Any,
        *,
        text: str,
        speaker_id: int,
        style: str,
        style_weight: float,
        length: float,
        pitch_scale: float,
    ) -> tuple[int, np.ndarray]:
        from style_bert_vits2.constants import Languages

        # そのほか（sdp_ratio・noise・line_split など）はライブラリの既定のまま
        return model.infer(
            text=text,
            language=Languages.JP,
            speaker_id=speaker_id,
            style=style,
            style_weight=style_weight,
            length=length,
            pitch_scale=pitch_scale,
        )


def to_flac(audio: np.ndarray, sample_rate: int) -> bytes:
    """音の配列を FLAC（16 ビット、モノラル）にする。"""
    buffer = io.BytesIO()
    sf.write(buffer, np.asarray(audio), sample_rate, format="FLAC", subtype="PCM_16")
    return buffer.getvalue()


class Synthesizer:
    """声を作る。1 本ずつ順に呼ばれる前提（スレッド 1 本の executor から呼ぶ）。"""

    def __init__(self, settings: Settings, engine: Engine) -> None:
        self._settings = settings
        self._engine = engine
        self._bert_loaded = False
        # 読み込んだ声（声の名前 → モデル）。ファイルを置き換えたら起動し直す
        self._models: dict[str, Any] = {}

    def synthesize(self, params: SynthParams) -> SynthResult:
        started = time.monotonic()
        self._ensure_bert()
        voice = find_voice(self._settings.voices_dir, params.voice)
        if voice is None:
            raise SynthError("voice_not_found", f"声「{params.voice}」が見つかりません")
        if params.style not in voice.styles:
            raise SynthError(
                "style_not_found", f"声「{params.voice}」にスタイル「{params.style}」がありません"
            )
        try:
            model = self._models.get(voice.name)
            if model is None:
                logger.info("声「%s」を読み込みます", voice.name)
                model = self._engine.load_voice(voice)
                self._models[voice.name] = model
            sample_rate, audio = self._engine.infer(
                model,
                text=params.text,
                speaker_id=voice.speaker_id,
                style=params.style,
                style_weight=params.style_weight,
                # 速さは length の逆数（length が大きいほどゆっくり）
                length=1.0 / params.speed,
                pitch_scale=params.pitch,
            )
            flac = to_flac(audio, sample_rate)
        except Exception as exc:
            logger.exception("声を生成できませんでした")
            raise SynthError("synthesis_failed", f"声を生成できませんでした：{exc}") from exc
        return SynthResult(
            flac=flac,
            sample_rate=sample_rate,
            duration_sec=round(len(audio) / sample_rate, 2),
            elapsed_ms=int((time.monotonic() - started) * 1000),
        )

    def _ensure_bert(self) -> None:
        if self._bert_loaded:
            return
        bert_dir = self._settings.bert_dir
        if not (bert_dir / "config.json").is_file():
            raise SynthError("bert_not_found", f"BERT のモデルがありません（{bert_dir}）")
        logger.info("BERT を読み込みます")
        try:
            self._engine.load_bert(bert_dir)
        except Exception as exc:
            logger.exception("BERT を読み込めませんでした")
            raise SynthError("synthesis_failed", f"BERT を読み込めませんでした：{exc}") from exc
        self._bert_loaded = True
