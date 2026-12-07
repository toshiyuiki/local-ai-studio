"""設定値（環境変数）。08_backend_additions.md の「6.」。"""

import os
from dataclasses import dataclass

# 使う Forma の版。起動時に `forma --version` と比べ、違えば起動しない
EXPECTED_FORMA_VERSION = "0.4.2"


@dataclass(frozen=True)
class Settings:
    # Forma のコマンドの場所
    forma_bin: str
    # 1 本の計算の上限（秒）
    time_limit_sec: float
    # 1 本の計算のメモリの上限（MB。RLIMIT_AS）
    memory_limit_mb: int
    # できた GLB の上限（MB）
    max_output_mb: float
    # プレビューの画像の大きさ（px。正方形）
    render_size: int


def get_settings() -> Settings:
    """環境変数から設定値を読む。空の値は既定値として扱う。"""

    def env(name: str, default: str) -> str:
        return os.environ.get(name) or default

    return Settings(
        forma_bin=env("FORMA_BIN", "/usr/local/bin/forma"),
        time_limit_sec=float(env("FORMA_TIME_LIMIT_SEC", "10")),
        memory_limit_mb=int(env("FORMA_MEMORY_LIMIT_MB", "1024")),
        max_output_mb=float(env("FORMA_MAX_OUTPUT_MB", "10")),
        render_size=int(env("FORMA_RENDER_SIZE", "512")),
    )
