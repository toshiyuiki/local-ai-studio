"""文書をチャンクに分ける（22_api_rag.md の「2.」）。DB・Ollama には依存しない。"""

# チャンクの大きさと、前のチャンクと重ねる文字数
CHUNK_SIZE = 400
CHUNK_OVERLAP = 80


def normalize_newlines(text: str) -> str:
    """改行（CRLF・CR）を LF にそろえる。"""
    return text.replace("\r\n", "\n").replace("\r", "\n")


def split_into_chunks(text: str, size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    """本文を size 文字ずつに区切り、前のチャンクと overlap 文字を重ねる。

    次のチャンクは size - overlap 文字先から始める。文字数は len()（コードポイントの数）で数え、
    区切る位置は文字数だけで決める（文や段落の切れ目は見ない）。
    空白・改行だけのチャンクは作らない（返さない）。最後のチャンクが、前のチャンクに
    すべて含まれる（重なりの部分だけになる）ときも作らない。
    """
    if size <= 0 or not 0 <= overlap < size:
        raise ValueError("size は 1 以上、overlap は 0 以上 size 未満にしてください")
    step = size - overlap
    chunks: list[str] = []
    start = 0
    while start < len(text):
        chunk = text[start : start + size]
        if chunk.strip():
            chunks.append(chunk)
        if start + size >= len(text):
            break
        start += step
    return chunks
