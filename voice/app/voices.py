"""声の一覧。28_api_voice.md の「2.」の「声の置き方」。

声のフォルダ（`voices/<名前>/`）に config.json・style_vectors.npy・*.safetensors（1 つだけ）が
そろっているものを声として扱う。一覧は呼ばれるたびにフォルダを読む
（フォルダに置けば、起動し直さなくても一覧に出る）。
"""

import json
import logging
import re
from dataclasses import dataclass
from pathlib import Path

logger = logging.getLogger("uvicorn.error")

# 声の名前（フォルダの名前）の決まり。. で始まる名前（隠しフォルダ・..）は使わない
VOICE_NAME_PATTERN = re.compile(r"^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$")


@dataclass(frozen=True)
class Voice:
    name: str
    # スタイルの名前（config.json の data.style2id の並び）
    styles: list[str]
    # 使う話者の ID（data.spk2id の最初の話者）
    speaker_id: int
    model_path: Path
    config_path: Path
    style_vec_path: Path


def load_voice_info(folder: Path) -> Voice | None:
    """フォルダを 1 つの声として読む。声として使えなければ None。"""
    if not folder.is_dir() or not VOICE_NAME_PATTERN.fullmatch(folder.name):
        return None
    config_path = folder / "config.json"
    style_vec_path = folder / "style_vectors.npy"
    models = sorted(path for path in folder.glob("*.safetensors") if path.is_file())
    if not config_path.is_file() or not style_vec_path.is_file() or len(models) != 1:
        return None
    try:
        data = json.loads(config_path.read_text(encoding="utf-8"))["data"]
        styles = [str(name) for name in data["style2id"]]
        speaker_id = int(next(iter(data["spk2id"].values())))
    except (OSError, ValueError, KeyError, TypeError, AttributeError, StopIteration):
        # 壊れた config.json は、一覧に出さずにログだけ出す
        logger.warning("声「%s」の config.json を読めません", folder.name)
        return None
    if not styles:
        return None
    return Voice(
        name=folder.name,
        styles=styles,
        speaker_id=speaker_id,
        model_path=models[0],
        config_path=config_path,
        style_vec_path=style_vec_path,
    )


def list_voices(voices_dir: Path) -> list[Voice]:
    """声の一覧（名前の順）。フォルダがなければ空。"""
    if not voices_dir.is_dir():
        return []
    voices = (load_voice_info(folder) for folder in sorted(voices_dir.iterdir()))
    return [voice for voice in voices if voice is not None]


def find_voice(voices_dir: Path, name: str) -> Voice | None:
    """名前の声を探す。名前の決まりに合わない名前（パスの文字など）は探さない。"""
    if not VOICE_NAME_PATTERN.fullmatch(name):
        return None
    return load_voice_info(voices_dir / name)
