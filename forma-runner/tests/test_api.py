"""API のテスト（本物の Forma のコマンドを動かす）。26_api_model3d.md の「2.」「8.」。"""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

from app.config import EXPECTED_FORMA_VERSION
from tests.conftest import MUG_SCRIPT, SEPARATED_SCRIPT, from_base64, to_base64

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
GLB_MAGIC = b"glTF"


def many_cuts_script(count: int) -> str:
    """くり抜きを重ねた台本（計算が終わらない）。"""
    points = ", ".join(
        f"({(i % 20) * 0.04 - 0.38:.3f}, {(i // 20) * 0.04 - 0.38:.3f}, 0)" for i in range(count)
    )
    return f"plate = box(1, 1, 0.1) | cut(cyl(0.01, 1, segs=64), at=[{points}])\n"


def error_of(response) -> dict:
    assert response.status_code == 400, response.text
    return response.json()["detail"]


# --- /health・/guide ---


def test_health(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "forma_version": EXPECTED_FORMA_VERSION}


def test_guide_has_spec_and_notes(client: TestClient) -> None:
    response = client.get("/guide")
    assert response.status_code == 200
    assert response.headers["content-type"] == "text/plain; charset=utf-8"
    text = response.text
    # Forma の言語の説明（forma spec）の後ろに注意が付く
    assert text.startswith("Forma-Pipe")
    assert text.index("Forma-Pipe") < text.index("このアプリで台本を書くときの注意")
    assert "`load`・`import` は使えません" in text


# --- /eval：成功 ---


def test_eval_makes_glb_png_and_stats(client: TestClient) -> None:
    response = client.post("/eval", json={"script": MUG_SCRIPT})
    assert response.status_code == 200, response.text
    body = response.json()
    assert from_base64(body["glb"])[:4] == GLB_MAGIC
    png = from_base64(body["preview_png"])
    assert png[:8] == PNG_SIGNATURE
    # PNG の大きさ（IHDR の幅・高さ）は既定の 512
    assert int.from_bytes(png[16:20]) == 512
    assert int.from_bytes(png[20:24]) == 512
    stats = body["stats"]
    # 出力された部品（mug）の外形の寸法
    assert stats["size"] == pytest.approx([1.305, 1.0, 1.0], abs=1e-4)
    assert stats["vertex_count"] > 0
    assert stats["face_count"] > 0
    assert stats["components"] == 1
    assert stats["watertight"] is True
    assert isinstance(body["warnings"], list)
    assert body["elapsed_ms"] >= 0
    assert body["forma_version"] == EXPECTED_FORMA_VERSION


def test_eval_counts_separated_components(client: TestClient) -> None:
    response = client.post("/eval", json={"script": SEPARATED_SCRIPT})
    assert response.status_code == 200, response.text
    stats = response.json()["stats"]
    assert stats["components"] == 2
    assert stats["size"] == pytest.approx([0.6, 0.1, 0.1], abs=1e-4)


def test_eval_uses_render_size(make_client: Callable[..., TestClient]) -> None:
    client = make_client(render_size=128)
    response = client.post("/eval", json={"script": SEPARATED_SCRIPT})
    png = from_base64(response.json()["preview_png"])
    assert int.from_bytes(png[16:20]) == 128


# --- /eval：エラー ---


def test_eval_script_error_message(client: TestClient) -> None:
    detail = error_of(client.post("/eval", json={"script": "a = cyl(0.04, 0.1\n"}))
    assert detail == {"code": "script_error", "message": "line 2: expected RParen, got Eof"}


def test_eval_unknown_op(client: TestClient) -> None:
    detail = error_of(client.post("/eval", json={"script": "a = box(1, 1, 1) | twist()\n"}))
    assert detail["code"] == "script_error"
    assert detail["message"] == "line 1: | twist(): unknown pipeline op 'twist'"


@pytest.mark.parametrize(
    "script",
    [
        'model = load("x.glb")',
        'model = load ("x.glb")',
        'import("parts.forma")',
        'a = box(1, 1, 1)\nb = import\t("x")',
        # Forma は 1load( を「1」と「load(」に分けて読むため、数字の後ろも拒否する
        'model = 1load("x.glb")',
        'a = 0*1import("x")',
    ],
)
def test_eval_rejects_load_and_import(client: TestClient, script: str) -> None:
    detail = error_of(client.post("/eval", json={"script": script}))
    assert detail["code"] == "load_not_allowed"


def test_eval_allows_names_containing_load(client: TestClient) -> None:
    # 名前の一部に load を含むだけなら拒否しない
    response = client.post("/eval", json={"script": "payload = box(1, 1, 1)\n"})
    assert response.status_code == 200, response.text


def test_eval_timeout(make_client: Callable[..., TestClient]) -> None:
    client = make_client(time_limit_sec=1)
    detail = error_of(client.post("/eval", json={"script": many_cuts_script(400)}))
    assert detail == {"code": "timeout", "message": "計算が 1 秒を超えたため止めました"}
    # 止めたあとも次の台本を計算できる
    assert client.post("/eval", json={"script": SEPARATED_SCRIPT}).status_code == 200


def test_eval_too_large(make_client: Callable[..., TestClient]) -> None:
    # マグカップの GLB は 70KB ほど
    client = make_client(max_output_mb=0.01)
    detail = error_of(client.post("/eval", json={"script": MUG_SCRIPT}))
    assert detail["code"] == "too_large"


def test_eval_memory_limit_is_crashed(make_client: Callable[..., TestClient]) -> None:
    # メモリの上限を超えると、Forma は異常終了する
    client = make_client(memory_limit_mb=64)
    detail = error_of(client.post("/eval", json={"script": "a = sphere(1) | subsurf(levels=8)\n"}))
    assert detail["code"] == "crashed"


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"script": 123},
        {"script": ""},
        {"script": "   \n"},
        {"script": "a = box(1, 1, 1)\x00"},
        {"script": "#" * 20_001},
    ],
)
def test_eval_validation(client: TestClient, payload: dict) -> None:
    assert client.post("/eval", json=payload).status_code == 422


def test_eval_accepts_max_length(client: TestClient) -> None:
    script = "a = box(1, 1, 1)\n"
    script += "#" * (20_000 - len(script))
    assert client.post("/eval", json={"script": script}).status_code == 200


def test_error_message_is_truncated(client: TestClient) -> None:
    # 長い名前の未知の命令で、エラーの文を 1,000 文字より長くする
    name = "x" * 2000
    detail = error_of(client.post("/eval", json={"script": f"a = box(1, 1, 1) | {name}()\n"}))
    assert detail["code"] == "script_error"
    assert len(detail["message"]) == 1000


# --- /convert ---


def test_convert_glb_to_stl(client: TestClient) -> None:
    glb = client.post("/eval", json={"script": SEPARATED_SCRIPT}).json()["glb"]
    response = client.post("/convert", json={"glb": glb, "format": "stl"})
    assert response.status_code == 200, response.text
    stl = from_base64(response.json()["data"])
    # バイナリの STL：80 バイトの見出し + 三角形の数（4 バイト）+ 三角形ごとに 50 バイト
    triangles = int.from_bytes(stl[80:84], "little")
    assert triangles == 24
    assert len(stl) == 84 + 50 * triangles


@pytest.mark.parametrize("glb", [to_base64(b"not a glb file"), "%%%not base64%%%", ""])
def test_convert_invalid_glb(client: TestClient, glb: str) -> None:
    detail = error_of(client.post("/convert", json={"glb": glb, "format": "stl"}))
    assert detail["code"] == "invalid_glb"


def test_convert_unknown_format(client: TestClient) -> None:
    response = client.post("/convert", json={"glb": to_base64(b"x"), "format": "obj"})
    assert response.status_code == 422
