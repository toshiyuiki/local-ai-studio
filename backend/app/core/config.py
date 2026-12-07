"""設定値（環境変数から読む）。"""

from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """アプリの設定値。"""

    model_config = SettingsConfigDict(extra="ignore")

    # DB の接続先
    database_url: str
    # テスト用 DB の接続先（テストのときだけ使う）
    test_database_url: str | None = None
    # 実行環境
    app_env: Literal["development", "test"] = "development"
    # 最初の管理者のログイン ID とパスワード（ユーザーが0人のときだけ、起動時に使う）。
    # docker-compose.yml から空文字が渡されることがあるため、空文字も「未設定」として扱う
    initial_admin_login_id: str | None = None
    initial_admin_password: str | None = None
    # Ollama の接続先（21_api_llm_chat.md の「2.」）
    ollama_base_url: str = "http://ollama:11434"
    # 取り込む LLM の GGUF を置くフォルダ（コンテナの中のパス。08_backend_additions.md の「15.」）
    llm_import_dir: str = "/llm-import"
    # 埋め込みに使う Ollama のモデル（08_backend_additions.md の「3.」。768 次元のモデルにする）
    embedding_model: str = "granite-embedding:278m"
    # 埋め込みの作業者を動かすか（テストでは false にする）
    embedding_worker_enabled: bool = True
    # ComfyUI の接続先（23_api_image.md の「2.」）
    comfyui_base_url: str = "http://comfyui:8188"
    # 生成の作業者を動かすか（テストでは false にする。23_api_image.md の「5.」）
    image_worker_enabled: bool = True
    # image-embedder の接続先（25_api_image_search.md の「2.」）
    image_embedder_base_url: str = "http://image-embedder:8000"
    # 画像の特徴を作る作業者を動かすか（テストでは false にする。25_api_image_search.md の「4.」）
    image_embedding_worker_enabled: bool = True
    # 類似画像の検索で「ほぼ同じ」とするスコア（0〜1。25_api_image_search.md の「1.」）
    image_similar_threshold: float = Field(default=0.80, ge=0.0, le=1.0)
    # forma-runner の接続先（26_api_model3d.md の「2.」）
    forma_runner_base_url: str = "http://forma-runner:8000"
    # 3D モデルの 1 本の計算の上限（秒）と、できた GLB の上限（MB）。forma-runner と同じ値にする。
    # backend ではエラーの文に使う（08_backend_additions.md の「6.」）
    forma_time_limit_sec: float = Field(default=10, gt=0)
    forma_max_output_mb: float = Field(default=10, gt=0)
    # 効果音のモデル（ComfyUI の checkpoints）と文章の読み取りのモデル（text_encoders）の
    # ファイル名（08_backend_additions.md の「7.」）
    sound_model: str = "stable-audio-open-1.0.safetensors"
    sound_text_encoder: str = "t5-base.safetensors"
    # 効果音の作業者を動かすか（テストでは false にする。27_api_sound.md の「4.」）
    sound_worker_enabled: bool = True
    # voice の接続先（28_api_voice.md の「2.」）
    voice_base_url: str = "http://voice:8000"
    # ボイスの作業者を動かすか（テストでは false にする。28_api_voice.md の「3.」）
    voice_worker_enabled: bool = True


@lru_cache
def get_settings() -> Settings:
    """設定値を返す（一度だけ読み込む）。"""
    return Settings()
