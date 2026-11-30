"""モデルのファイルを Hugging Face から取得する（scripts/setup-models.ps1 から呼ぶ）。

使い方：docker compose run --rm -e HF_HUB_OFFLINE=0 image-embedder python -m app.download

設定値のリビジョン（コミットの ID）の版を、HF_HOME（/models）に取得する。
読み込みに要るファイル（設定・前処理の設定・重み）だけを取る。
"""

from huggingface_hub import list_repo_files, snapshot_download

from app.config import get_settings

# 設定と、画像の前処理の設定
CONFIG_FILES = ["config.json", "preprocessor_config.json"]
# 重みのファイル。safetensors があればそれを、なければ PyTorch の形式を取る
WEIGHT_FILES = ["model.safetensors", "pytorch_model.bin"]


def select_files(repo_files: list[str]) -> list[str]:
    """取得するファイルを選ぶ。"""
    weight = next((name for name in WEIGHT_FILES if name in repo_files), None)
    if weight is None:
        raise RuntimeError(f"重みのファイル（{' か '.join(WEIGHT_FILES)}）が見つかりません")
    return [name for name in CONFIG_FILES if name in repo_files] + [weight]


def download(model: str, revision: str) -> None:
    files = select_files(list_repo_files(model, revision=revision))
    print(f"{model}（{revision}）を取得します：{', '.join(files)}", flush=True)
    snapshot_download(model, revision=revision, allow_patterns=files)


def main() -> None:
    settings = get_settings()
    download(settings.character_model, settings.character_model_revision)
    download(settings.similar_model, settings.similar_model_revision)
    print("モデルの取得が完了しました", flush=True)


if __name__ == "__main__":
    main()
