"""テストで使う、埋め込み・特徴のベクトル（Ollama の埋め込みと image-embedder の特徴で共通）。"""


def unit_vector(index: int, dimensions: int) -> list[float]:
    """index の次元だけが 1 の、長さ 1 のベクトル（検索の順番・距離をテストで決めるため）。"""
    vector = [0.0] * dimensions
    vector[index] = 1.0
    return vector
