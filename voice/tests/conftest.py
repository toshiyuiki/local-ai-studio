"""テストの共通設定：生成の部分（Style-Bert-VITS2）を偽物にした TestClient。

モデルは読み込まない。声のフォルダは一時フォルダに作る。
"""

import json
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.voices import Voice

STYLES = ["Neutral", "Angry", "Happy"]
SAMPLE_RATE = 44100


@dataclass
class FakeEngine:
    """呼ばれた内容を記録し、無音を返す偽物。"""

    bert_loads: list[Path] = field(default_factory=list)
    voice_loads: list[str] = field(default_factory=list)
    infer_calls: list[dict[str, Any]] = field(default_factory=list)
    # 音の長さ（秒）
    seconds: float = 0.5
    # 例外を出させるとき
    infer_error: Exception | None = None
    bert_error: Exception | None = None

    def load_bert(self, bert_dir: Path) -> None:
        if self.bert_error is not None:
            raise self.bert_error
        self.bert_loads.append(bert_dir)

    def load_voice(self, voice: Voice) -> Any:
        self.voice_loads.append(voice.name)
        return f"model:{voice.name}"

    def infer(self, model: Any, **kwargs: Any) -> tuple[int, np.ndarray]:
        if self.infer_error is not None:
            raise self.infer_error
        self.infer_calls.append({"model": model, **kwargs})
        return SAMPLE_RATE, np.zeros(int(SAMPLE_RATE * self.seconds), dtype=np.int16)


def make_voice_folder(
    voices_dir: Path,
    name: str,
    styles: list[str] | None = None,
    spk2id: dict[str, int] | None = None,
    safetensors: int = 1,
) -> Path:
    """声のフォルダを作る（中身は空のファイル。config.json だけは読める形にする）。"""
    folder = voices_dir / name
    folder.mkdir(parents=True)
    style2id = {style: i for i, style in enumerate(styles if styles is not None else STYLES)}
    config = {"data": {"style2id": style2id, "spk2id": spk2id or {name: 0}}}
    (folder / "config.json").write_text(json.dumps(config), encoding="utf-8")
    (folder / "style_vectors.npy").write_bytes(b"")
    for i in range(safetensors):
        (folder / f"{name}_e1_s{i}.safetensors").write_bytes(b"")
    return folder


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    bert_dir = tmp_path / "bert"
    bert_dir.mkdir()
    (bert_dir / "config.json").write_text("{}", encoding="utf-8")
    voices_dir = tmp_path / "voices"
    voices_dir.mkdir()
    return Settings(bert_dir=bert_dir, voices_dir=voices_dir, torch_num_threads=0)


@pytest.fixture
def engine() -> FakeEngine:
    return FakeEngine()


@pytest.fixture
def make_client(settings: Settings, engine: FakeEngine) -> Iterator[Callable[[], TestClient]]:
    clients: list[TestClient] = []

    def factory() -> TestClient:
        test_client = TestClient(create_app(lambda: settings, lambda _settings: engine))
        # with と同じく lifespan を動かす
        test_client.__enter__()
        clients.append(test_client)
        return test_client

    yield factory
    for test_client in clients:
        test_client.__exit__(None, None, None)


@pytest.fixture
def client(make_client: Callable[[], TestClient]) -> TestClient:
    return make_client()
