"""設定値（環境変数）。08_backend_additions.md の「8.」。"""

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    # BERT（ku-nlp/deberta-v2-large-japanese-char-wwm）のフォルダ
    bert_dir: Path
    # 声のフォルダ（この下のフォルダ 1 つが 1 つの声）
    voices_dir: Path
    # PyTorch のスレッドの数（0 なら PyTorch の既定のまま）
    torch_num_threads: int


def get_settings() -> Settings:
    """環境変数から設定値を読む。空の値は既定値として扱う。"""

    def env(name: str, default: str) -> str:
        return os.environ.get(name) or default

    return Settings(
        bert_dir=Path(env("VOICE_BERT_DIR", "/models/bert")),
        voices_dir=Path(env("VOICE_MODELS_DIR", "/models/voices")),
        torch_num_threads=int(env("TORCH_NUM_THREADS", "8")),
    )
