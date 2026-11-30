"""モデルの取得で選ぶファイルのテスト（ネットワークには接続しない）。"""

import pytest

from app.download import select_files


def test_select_files_prefers_safetensors() -> None:
    files = ["config.json", "preprocessor_config.json", "model.safetensors", "pytorch_model.bin"]
    assert select_files(files) == ["config.json", "preprocessor_config.json", "model.safetensors"]


def test_select_files_falls_back_to_pytorch_bin() -> None:
    # CLIP（openai/clip-vit-base-patch32）は、取得する版に safetensors がない
    files = ["config.json", "preprocessor_config.json", "pytorch_model.bin", "tf_model.h5"]
    assert select_files(files) == ["config.json", "preprocessor_config.json", "pytorch_model.bin"]


def test_select_files_requires_weights() -> None:
    with pytest.raises(RuntimeError):
        select_files(["config.json"])
