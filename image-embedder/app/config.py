"""設定値（環境変数）。08_backend_additions.md の「5.」。"""

import os
from dataclasses import dataclass

# 取得したときのコミットの ID（2026-11-24 の試しで使った版）
DEFAULT_CHARACTER_MODEL = "openai/clip-vit-base-patch32"
DEFAULT_CHARACTER_MODEL_REVISION = "3d74acf9a28c67741b2f4f2ea7635f0aaf6f0268"
DEFAULT_SIMILAR_MODEL = "facebook/dinov2-base"
DEFAULT_SIMILAR_MODEL_REVISION = "f9e44c814b77203eaa57a6bdbbd535f21ede1415"


@dataclass(frozen=True)
class Settings:
    # 同じキャラの検索に使うモデル（CLIP）
    character_model: str
    character_model_revision: str
    # 類似画像の検索に使うモデル（DINOv2）
    similar_model: str
    similar_model_revision: str
    # PyTorch が計算に使うスレッドの数
    torch_num_threads: int


def get_settings() -> Settings:
    """環境変数から設定値を読む。空の値は既定値として扱う。"""

    def env(name: str, default: str) -> str:
        return os.environ.get(name) or default

    return Settings(
        character_model=env("CHARACTER_MODEL", DEFAULT_CHARACTER_MODEL),
        character_model_revision=env("CHARACTER_MODEL_REVISION", DEFAULT_CHARACTER_MODEL_REVISION),
        similar_model=env("SIMILAR_MODEL", DEFAULT_SIMILAR_MODEL),
        similar_model_revision=env("SIMILAR_MODEL_REVISION", DEFAULT_SIMILAR_MODEL_REVISION),
        torch_num_threads=int(env("TORCH_NUM_THREADS", "4")),
    )
