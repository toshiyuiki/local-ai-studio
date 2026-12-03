"""runner.py の小さな関数のテスト（Forma のコマンドを動かさない）。"""

from app.runner import FormaError, _error_message, _parse_json


def test_error_message_prefers_error() -> None:
    result = {"ok": False, "error": "line 1: oops", "warnings": ["w"]}
    assert _error_message(result, b"stderr") == "line 1: oops"


def test_error_message_uses_warnings_for_invalid_solid() -> None:
    # 終了コード 3（--strict で立体にならない）のときは error がなく、理由が warnings に入る
    result = {
        "ok": False,
        "warnings": ["part 'a' invalid solid (WT=false ...)", "part 'a' has 2 micro-sliver faces"],
    }
    assert _error_message(result, b"") == (
        "part 'a' invalid solid (WT=false ...); part 'a' has 2 micro-sliver faces"
    )


def test_error_message_falls_back_to_stderr() -> None:
    assert _error_message({}, b"ERR: cannot read\n") == "ERR: cannot read"
    assert _error_message({}, b"") == "台本を計算できませんでした"


def test_parse_json_reads_last_line() -> None:
    assert _parse_json(b'note\n{"ok": true}\n') == {"ok": True}
    assert _parse_json(b"not json") == {}
    assert _parse_json(b"") == {}
    assert _parse_json(b"[1, 2]") == {}


def test_forma_error_truncates_message() -> None:
    error = FormaError("script_error", "x" * 1500)
    assert len(error.message) == 1000
