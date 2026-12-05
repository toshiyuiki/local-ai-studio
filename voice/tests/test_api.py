"""API のテスト（生成の部分は偽物）。28_api_voice.md の「2.」「9.」。"""

import base64
import io
from collections.abc import Callable

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import STYLE_BERT_VITS2_VERSION
from tests.conftest import SAMPLE_RATE, STYLES, FakeEngine, make_voice_folder


def body(**overrides: object) -> dict:
    data = {"text": "こんにちは。", "voice": "voice-a", "style": "Happy"}
    data.update(overrides)
    return data


def error_of(response) -> dict:
    assert response.status_code == 400, response.text
    return response.json()["detail"]


@pytest.fixture
def voice_a(settings: Settings) -> None:
    make_voice_folder(settings.voices_dir, "voice-a")


# --- /health・/voices ---


def test_health(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "style_bert_vits2_version": STYLE_BERT_VITS2_VERSION,
    }
    assert STYLE_BERT_VITS2_VERSION == "2.5.0"


def test_voices(client: TestClient, settings: Settings) -> None:
    assert client.get("/voices").json() == []
    make_voice_folder(settings.voices_dir, "voice-b", styles=["Neutral"])
    make_voice_folder(settings.voices_dir, "voice-a")
    # 起動し直さなくても一覧に出る
    assert client.get("/voices").json() == [
        {"name": "voice-a", "styles": STYLES},
        {"name": "voice-b", "styles": ["Neutral"]},
    ]


def test_voices_without_bert(client: TestClient, settings: Settings, voice_a: None) -> None:
    (settings.bert_dir / "config.json").unlink()
    assert [voice["name"] for voice in client.get("/voices").json()] == ["voice-a"]


def test_startup_does_not_load_models(client: TestClient, engine: FakeEngine) -> None:
    client.get("/health")
    assert engine.bert_loads == []
    assert engine.voice_loads == []


# --- /synthesize：成功 ---


def test_synthesize_returns_flac(client: TestClient, engine: FakeEngine, voice_a: None) -> None:
    engine.seconds = 1.5
    response = client.post("/synthesize", json=body())
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["sample_rate"] == SAMPLE_RATE
    assert data["duration_sec"] == 1.5
    assert data["style_bert_vits2_version"] == STYLE_BERT_VITS2_VERSION
    assert isinstance(data["elapsed_ms"], int)
    flac = base64.b64decode(data["audio"], validate=True)
    assert flac[:4] == b"fLaC"
    audio, rate = sf.read(io.BytesIO(flac), dtype="int16")
    assert rate == SAMPLE_RATE
    assert audio.ndim == 1
    assert len(audio) == int(SAMPLE_RATE * 1.5)


def test_synthesize_passes_params(client: TestClient, engine: FakeEngine, voice_a: None) -> None:
    response = client.post(
        "/synthesize", json=body(speed=2.0, style_weight=5.5, pitch=1.2, text="一行目\n二行目")
    )
    assert response.status_code == 200, response.text
    assert engine.infer_calls == [
        {
            "model": "model:voice-a",
            "text": "一行目\n二行目",
            "speaker_id": 0,
            "style": "Happy",
            "style_weight": 5.5,
            # 速さ 2.0 は length 0.5
            "length": 0.5,
            "pitch_scale": 1.2,
        }
    ]


def test_synthesize_defaults(client: TestClient, engine: FakeEngine, voice_a: None) -> None:
    assert client.post("/synthesize", json=body()).status_code == 200
    call = engine.infer_calls[0]
    assert (call["length"], call["style_weight"], call["pitch_scale"]) == (1.0, 1.0, 1.0)


def test_models_are_loaded_once(
    client: TestClient, engine: FakeEngine, settings: Settings, voice_a: None
) -> None:
    make_voice_folder(settings.voices_dir, "voice-b")
    for name in ("voice-a", "voice-a", "voice-b", "voice-a"):
        assert client.post("/synthesize", json=body(voice=name)).status_code == 200
    assert engine.bert_loads == [settings.bert_dir]
    assert engine.voice_loads == ["voice-a", "voice-b"]


def test_float_audio_is_converted(client: TestClient, engine: FakeEngine, voice_a: None) -> None:
    def infer(model: object, **kwargs: object) -> tuple[int, np.ndarray]:
        return SAMPLE_RATE, np.full(SAMPLE_RATE, 0.5, dtype=np.float32)

    engine.infer = infer  # type: ignore[method-assign]
    data = client.post("/synthesize", json=body()).json()
    audio, _ = sf.read(io.BytesIO(base64.b64decode(data["audio"])), dtype="int16")
    assert len(audio) == SAMPLE_RATE
    assert data["duration_sec"] == 1.0


# --- /synthesize：エラー ---


def test_bert_not_found(client: TestClient, settings: Settings, voice_a: None) -> None:
    (settings.bert_dir / "config.json").unlink()
    assert error_of(client.post("/synthesize", json=body()))["code"] == "bert_not_found"


def test_bert_load_failure(client: TestClient, engine: FakeEngine, voice_a: None) -> None:
    engine.bert_error = RuntimeError("壊れた BERT")
    error = error_of(client.post("/synthesize", json=body()))
    assert error["code"] == "synthesis_failed"
    # 次の呼び出しで読み込み直す
    engine.bert_error = None
    assert client.post("/synthesize", json=body()).status_code == 200


def test_voice_not_found(client: TestClient, settings: Settings) -> None:
    make_voice_folder(settings.voices_dir, "incomplete", safetensors=0)
    for name in ("missing", "incomplete", "../bert"):
        error = error_of(client.post("/synthesize", json=body(voice=name)))
        assert error == {"code": "voice_not_found", "message": f"声「{name}」が見つかりません"}


def test_style_not_found(client: TestClient, voice_a: None) -> None:
    error = error_of(client.post("/synthesize", json=body(style="Sad")))
    assert error == {
        "code": "style_not_found",
        "message": "声「voice-a」にスタイル「Sad」がありません",
    }


def test_synthesis_failed(client: TestClient, engine: FakeEngine, voice_a: None) -> None:
    engine.infer_error = RuntimeError("x" * 2000)
    error = error_of(client.post("/synthesize", json=body()))
    assert error["code"] == "synthesis_failed"
    assert len(error["message"]) == 1000


@pytest.mark.parametrize(
    "overrides",
    [
        {"text": ""},
        {"text": "   \n"},
        {"text": "あ" * 301},
        {"text": "a\x00b"},
        {"voice": ""},
        {"voice": "v" * 101},
        {"style": ""},
        {"style": "s" * 51},
        {"speed": 0.4},
        {"speed": 2.1},
        {"style_weight": -0.1},
        {"style_weight": 10.1},
        {"pitch": 0.6},
        {"pitch": 1.4},
        {"speed": "fast"},
    ],
)
def test_validation(client: TestClient, voice_a: None, overrides: dict) -> None:
    assert client.post("/synthesize", json=body(**overrides)).status_code == 422


def test_accepts_limits(client: TestClient, voice_a: None) -> None:
    for overrides in (
        {"text": "あ" * 300, "speed": 0.5, "style_weight": 0.0, "pitch": 0.7},
        {"speed": 2.0, "style_weight": 10.0, "pitch": 1.3},
    ):
        assert client.post("/synthesize", json=body(**overrides)).status_code == 200


def test_missing_fields(make_client: Callable[[], TestClient]) -> None:
    client = make_client()
    assert client.post("/synthesize", json={"text": "こんにちは"}).status_code == 422
