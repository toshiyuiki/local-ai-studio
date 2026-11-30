"""文書のチャンクの分け方（app/services/chunking.py）のテスト。"""

import pytest

from app.services.chunking import normalize_newlines, split_into_chunks


def test_normalize_newlines() -> None:
    """CRLF・CR を LF にそろえる。"""
    assert normalize_newlines("a\r\nb\rc\nd") == "a\nb\nc\nd"


def test_short_text_is_one_chunk() -> None:
    """400 文字以下なら、1つのチャンクになる。"""
    assert split_into_chunks("あ" * 400) == ["あ" * 400]
    assert split_into_chunks("短い文書") == ["短い文書"]


def test_split_with_overlap() -> None:
    """400 文字ずつに区切り、前のチャンクと 80 文字を重ねる（次は 320 文字先から）。"""
    text = "".join(chr(0x4E00 + i) for i in range(1000))

    chunks = split_into_chunks(text)

    assert chunks == [text[0:400], text[320:720], text[640:1000]]
    # 前のチャンクの最後の 80 文字が、次のチャンクの最初の 80 文字になる
    assert chunks[0][-80:] == chunks[1][:80]


def test_last_chunk_inside_previous_is_not_created() -> None:
    """最後のチャンクが前のチャンクにすべて含まれるときは作らない。1文字でも先があれば作る。"""
    assert len(split_into_chunks("a" * 720)) == 2
    assert split_into_chunks("x" * 401) == ["x" * 400, "x" * 81]


def test_count_by_code_points() -> None:
    """文字数は Unicode のコードポイントの数で数える（絵文字も1文字）。"""
    text = "😀" * 401

    chunks = split_into_chunks(text)

    assert [len(chunk) for chunk in chunks] == [400, 81]


def test_blank_chunks_are_skipped() -> None:
    """空白・改行だけのチャンクは作らない。"""
    text = "a" * 10 + " " * 300 + "\n" * 500 + "b" * 10

    chunks = split_into_chunks(text)

    assert all(chunk.strip() for chunk in chunks)
    assert chunks[0].startswith("a")
    assert chunks[-1].endswith("b")


def test_empty_text() -> None:
    """空・空白だけの文字列ならチャンクはない。"""
    assert split_into_chunks("") == []
    assert split_into_chunks(" \n\t") == []


def test_invalid_size() -> None:
    """重なりが大きさ以上なら ValueError。"""
    with pytest.raises(ValueError):
        split_into_chunks("abc", size=10, overlap=10)
