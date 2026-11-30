"""埋め込みで共通に使うもの（22_api_rag.md の「4.」「6.」）。

埋め込みの作業者（app/services/embedding_worker.py）と、RAG の会話の質問の埋め込み
（app/api/rag_stream.py）で使う。
"""

from collections.abc import Sequence

from app.models.knowledge import EMBEDDING_DIMENSIONS

# 埋め込みのモデルが Ollama にないとき（文書の error_message と、RAG の error の行の detail）
EMBEDDING_MODEL_NOT_FOUND_MESSAGE = "埋め込みモデル「{model}」が Ollama にありません"


def has_embedding_dimensions(vector: Sequence[float]) -> bool:
    """埋め込みの次元が、列の次元（EMBEDDING_DIMENSIONS）と同じか（違うと保存・距離の計算ができない）。"""
    return len(vector) == EMBEDDING_DIMENSIONS
