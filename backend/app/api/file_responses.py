"""ファイル（画像・3D モデル）のバイト列を返す API で共通に使う値（26_api_model3d.md の「8.」）。

生成画像・ライブラリの画像・3D モデルの API で使う。
"""

from typing import Any

# 同じ ID のファイルが変わらないものの応答に付ける Cache-Control（ブラウザに1日持たせる）。
# 生成画像と 3D モデル（プレビュー・GLB・STL）で使う
IMMUTABLE_FILE_CACHE_CONTROL = "private, max-age=86400"


def binary_content(*content_types: str) -> dict[str, Any]:
    """ファイルのバイト列を返す応答の、OpenAPI の content。"""
    return {
        content_type: {"schema": {"type": "string", "format": "binary"}}
        for content_type in content_types
    }
