"""LLM のファイルからの取り込みと削除の API のテスト（21_api_llm_chat.md の「9.」）。

/api/admin/llm-imports（一覧・取り込み）と DELETE /api/admin/llm-models/{name}。
取り込みのフォルダはテストの一時フォルダにし、Ollama は偽物に差し替える。
"""

import hashlib
import os
import threading
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import anyio
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import DataError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import AuditLog, ProjectLlmModel, User
from app.services import llm_imports as llm_imports_service
from app.services import llm_models as llm_models_service
from app.services.audit import AuditActor, record_audit
from tests.conftest import (
    FORBIDDEN,
    JSON_HEADERS,
    OLLAMA_UNAVAILABLE,
    LlmModelAllower,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    login_as,
)
from tests.fake_ollama import FakeOllamaClient, ollama_model

IMPORTS_URL = "/api/admin/llm-imports"
MODELS_URL = "/api/admin/llm-models"
FILE_NAME = "qwen2.5-0.5b-instruct-q4_k_m.gguf"
FILE_CONTENT = b"GGUF-test-content"
DIGEST = hashlib.sha256(FILE_CONTENT).hexdigest()
NAME_MESSAGE = (
    "モデル名は、英小文字・数字・「.」「_」「-」で入力してください"
    "（「:」のあとにタグを付けられます）"
)


@pytest.fixture
def import_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """取り込みのフォルダを、テストの一時フォルダにする。"""
    directory = tmp_path / "llm-import"
    directory.mkdir()
    monkeypatch.setattr(get_settings(), "llm_import_dir", str(directory))
    return directory


def _write(directory: Path, name: str, content: bytes = FILE_CONTENT, mtime: int = 0) -> Path:
    path = directory / name
    path.write_bytes(content)
    if mtime:
        os.utime(path, (mtime, mtime))
    return path


def _audit_rows(db: Session) -> list[tuple[Any, ...]]:
    """操作ログの行（action・project_id・target_type・target_id・detail）を古い順に返す。"""
    db.expire_all()
    return [
        (row.action, row.project_id, row.target_type, row.target_id, row.detail)
        for row in db.scalars(
            select(AuditLog).where(AuditLog.action != "auth.login").order_by(AuditLog.id)
        )
    ]


# ---- 権限 ----


ENDPOINTS = [
    ("GET", IMPORTS_URL, None),
    ("POST", IMPORTS_URL, {"file_name": FILE_NAME, "model_name": "qwen"}),
    ("DELETE", f"{MODELS_URL}/qwen2.5:0.5b", None),
]


@pytest.mark.parametrize(("method", "path", "body"), ENDPOINTS)
def test_general_user_forbidden(
    client: TestClient,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    fake_ollama: FakeOllamaClient,
    import_dir: Path,
    method: str,
    path: str,
    body: dict[str, object] | None,
) -> None:
    """一般ユーザーは 403。"""
    add_member(create_project(), create_user())
    login_as(client, "yamada")

    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 403
    assert response.json() == FORBIDDEN


@pytest.mark.parametrize(("method", "path", "body"), ENDPOINTS)
def test_not_logged_in(
    client: TestClient, method: str, path: str, body: dict[str, object] | None
) -> None:
    """ログインしていなければ 401。"""
    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 401


# ---- GET /api/admin/llm-imports ----


def test_list_import_files(client: TestClient, admin: User, import_dir: Path) -> None:
    """直下の .gguf（大文字・小文字を問わない）だけを、ファイル名の順に返す。"""
    _write(import_dir, "b.gguf", b"12345", mtime=1_765_000_000)
    _write(import_dir, "A.GGUF", b"1", mtime=1_765_000_100)
    _write(import_dir, "readme.txt")
    _write(import_dir, ".hidden.gguf")
    (import_dir / "folder.gguf").mkdir()
    _write(import_dir / "folder.gguf", "inner.gguf")

    response = client.get(IMPORTS_URL)

    assert response.status_code == 200
    assert response.json() == [
        {
            "file_name": "A.GGUF",
            "size": 1,
            "modified_at": datetime.fromtimestamp(1_765_000_100, UTC)
            .isoformat()
            .replace("+00:00", "Z"),
        },
        {
            "file_name": "b.gguf",
            "size": 5,
            "modified_at": datetime.fromtimestamp(1_765_000_000, UTC)
            .isoformat()
            .replace("+00:00", "Z"),
        },
    ]


def test_list_import_files_skips_symlinks(tmp_path: Path, import_dir: Path) -> None:
    """シンボリックリンクは出さない（フォルダの外のファイルを読ませないため）。"""
    outside = _write(tmp_path, "outside.gguf")
    (import_dir / "link.gguf").symlink_to(outside)
    _write(import_dir, "real.gguf")

    files = llm_imports_service.list_import_files(import_dir)

    assert [file.file_name for file in files] == ["real.gguf"]


def test_list_import_files_without_folder(
    client: TestClient, admin: User, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """フォルダがないときは空の一覧。"""
    monkeypatch.setattr(get_settings(), "llm_import_dir", str(tmp_path / "ない"))

    response = client.get(IMPORTS_URL)

    assert response.status_code == 200
    assert response.json() == []


# ---- POST /api/admin/llm-imports ----


def test_import_llm(
    client: TestClient,
    admin: User,
    db: Session,
    fake_ollama: FakeOllamaClient,
    import_dir: Path,
) -> None:
    """ファイルを送ってモデルを作り、できた LLM を返す。タグがなければ「:latest」を付ける。"""
    _write(import_dir, FILE_NAME)

    response = client.post(
        IMPORTS_URL,
        json={"file_name": FILE_NAME, "model_name": "qwen2.5-0.5b-instruct-q4_k_m"},
        headers=JSON_HEADERS,
    )

    assert response.status_code == 201
    assert response.json() == {
        "name": "qwen2.5-0.5b-instruct-q4_k_m:latest",
        "parameter_size": "630.17M",
        "size": 397821319,
        "modified_at": "2026-11-12T14:24:15Z",
        "project_count": 0,
    }
    assert fake_ollama.pushed_blobs == [(DIGEST, FILE_CONTENT)]
    assert fake_ollama.create_calls == [("qwen2.5-0.5b-instruct-q4_k_m:latest", FILE_NAME, DIGEST)]
    assert _audit_rows(db) == [
        (
            "admin.llm_model.import",
            None,
            None,
            None,
            {
                "name": "qwen2.5-0.5b-instruct-q4_k_m:latest",
                "file_name": FILE_NAME,
                "size": len(FILE_CONTENT),
            },
        )
    ]
    # 元のファイルは消さない
    assert (import_dir / FILE_NAME).exists()


def test_import_llm_with_tag_and_existing_blob(
    client: TestClient, admin: User, fake_ollama: FakeOllamaClient, import_dir: Path
) -> None:
    """タグを付けた名前はそのまま使う。同じ中身の blob がすでにあれば送らない。"""
    _write(import_dir, FILE_NAME)
    fake_ollama.blobs.add(DIGEST)

    response = client.post(
        IMPORTS_URL, json={"file_name": FILE_NAME, "model_name": "qwen-ja:q4"}, headers=JSON_HEADERS
    )

    assert response.status_code == 201
    assert response.json()["name"] == "qwen-ja:q4"
    assert fake_ollama.pushed_blobs == []
    assert fake_ollama.create_calls == [("qwen-ja:q4", FILE_NAME, DIGEST)]


@pytest.mark.parametrize("taken", ["qwen:latest", "granite-embedding:278m"])
def test_import_llm_name_taken(
    client: TestClient,
    admin: User,
    db: Session,
    fake_ollama: FakeOllamaClient,
    import_dir: Path,
    taken: str,
) -> None:
    """同じ名前のモデル（埋め込み専用も含む）があれば 409。Ollama で作らない（上書きしない）。"""
    _write(import_dir, FILE_NAME)
    fake_ollama.models = [ollama_model("qwen:latest")]
    fake_ollama.other_model_names = {"granite-embedding:278m"}

    response = client.post(
        IMPORTS_URL, json={"file_name": FILE_NAME, "model_name": taken}, headers=JSON_HEADERS
    )

    assert response.status_code == 409
    assert response.json() == {"detail": f"同じ名前のモデルがすでにあります：{taken}"}
    assert fake_ollama.create_calls == []
    assert _audit_rows(db) == []


@pytest.mark.parametrize(
    "file_name", ["ない.gguf", "readme.txt", ".hidden.gguf", "../outside.gguf", "sub/inner.gguf"]
)
def test_import_llm_file_not_found(
    client: TestClient,
    admin: User,
    fake_ollama: FakeOllamaClient,
    import_dir: Path,
    tmp_path: Path,
    file_name: str,
) -> None:
    """一覧に出ないファイル（ない・.gguf でない・隠し・フォルダの外・中のフォルダ）は 404。"""
    _write(import_dir, "readme.txt")
    _write(import_dir, ".hidden.gguf")
    _write(tmp_path, "outside.gguf")
    (import_dir / "sub").mkdir()
    _write(import_dir / "sub", "inner.gguf")

    response = client.post(
        IMPORTS_URL, json={"file_name": file_name, "model_name": "qwen"}, headers=JSON_HEADERS
    )

    assert response.status_code == 404
    assert response.json() == {"detail": f"ファイルがありません：{file_name}"}
    assert fake_ollama.create_calls == []


@pytest.mark.parametrize(
    ("model_name", "message"),
    [
        ("Qwen", NAME_MESSAGE),
        ("qwen 0.5b", NAME_MESSAGE),
        ("-qwen", NAME_MESSAGE),
        ("qwen:", NAME_MESSAGE),
        ("qwen:a:b", NAME_MESSAGE),
        ("hf.co/user/model", NAME_MESSAGE),
        ("日本語", NAME_MESSAGE),
        (
            "a" * 195,
            "モデル名は、タグ（付けないときは「:latest」）を含めて 200 文字以内にしてください",
        ),
    ],
    ids=["upper", "space", "leading-dash", "empty-tag", "two-tags", "slash", "japanese", "long"],
)
def test_import_llm_invalid_name(
    client: TestClient,
    admin: User,
    fake_ollama: FakeOllamaClient,
    import_dir: Path,
    model_name: str,
    message: str,
) -> None:
    """名前の決まりに合わなければ 422（タグを付けたあとに 200 文字を超えるときも）。"""
    _write(import_dir, FILE_NAME)

    response = client.post(
        IMPORTS_URL, json={"file_name": FILE_NAME, "model_name": model_name}, headers=JSON_HEADERS
    )

    assert response.status_code == 422
    assert message in response.json()["detail"][0]["msg"]
    assert fake_ollama.create_calls == []


@pytest.mark.parametrize(
    "body",
    [
        {"file_name": "", "model_name": "qwen"},
        {"file_name": "a\x00.gguf", "model_name": "qwen"},
        {"file_name": FILE_NAME, "model_name": ""},
        {"file_name": FILE_NAME, "model_name": "a" * 201},
        {"file_name": FILE_NAME},
    ],
    ids=["empty-file", "nul", "empty-name", "too-long", "missing"],
)
def test_import_llm_invalid_body(
    client: TestClient,
    admin: User,
    fake_ollama: FakeOllamaClient,
    import_dir: Path,
    body: dict[str, object],
) -> None:
    """空・NUL 文字・長すぎる・足りない本文は 422。"""
    response = client.post(IMPORTS_URL, json=body, headers=JSON_HEADERS)

    assert response.status_code == 422


def test_import_llm_not_completion(
    client: TestClient,
    admin: User,
    db: Session,
    fake_ollama: FakeOllamaClient,
    import_dir: Path,
) -> None:
    """できたモデルが LLM でなければ（埋め込み専用など）、Ollama から消して 400。"""
    _write(import_dir, FILE_NAME)
    fake_ollama.create_not_llm = True

    response = client.post(
        IMPORTS_URL, json={"file_name": FILE_NAME, "model_name": "embed"}, headers=JSON_HEADERS
    )

    assert response.status_code == 400
    assert response.json() == {
        "detail": "LLM として使えないモデルです（埋め込み専用など）。取り込みを取り消しました"
    }
    assert fake_ollama.delete_calls == ["embed:latest"]
    assert fake_ollama.other_model_names == set()
    assert _audit_rows(db) == []


def test_import_llm_not_completion_delete_fails(
    client: TestClient,
    admin: User,
    db: Session,
    fake_ollama: FakeOllamaClient,
    import_dir: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """LLM でないモデルを Ollama から消せなくても 400（LLM として使えない）にし、ログに出す。"""
    _write(import_dir, FILE_NAME)
    fake_ollama.create_not_llm = True
    fake_ollama.delete_unavailable = True

    response = client.post(
        IMPORTS_URL, json={"file_name": FILE_NAME, "model_name": "embed"}, headers=JSON_HEADERS
    )

    assert response.status_code == 400
    assert response.json() == {
        "detail": "LLM として使えないモデルです（埋め込み専用など）。取り込みを取り消しました"
    }
    assert fake_ollama.delete_calls == ["embed:latest"]
    assert "LLM として使えないモデル「embed:latest」を Ollama から消せませんでした" in caplog.text
    assert _audit_rows(db) == []


def test_import_llm_ollama_error(
    client: TestClient, admin: User, fake_ollama: FakeOllamaClient, import_dir: Path
) -> None:
    """Ollama がモデルを作れなかったときは 400（Ollama のメッセージを付ける）。"""
    _write(import_dir, FILE_NAME)
    fake_ollama.create_error = "unsupported file type [104 101 108 108]"

    response = client.post(
        IMPORTS_URL, json={"file_name": FILE_NAME, "model_name": "qwen"}, headers=JSON_HEADERS
    )

    assert response.status_code == 400
    assert response.json() == {
        "detail": "Ollama が取り込めませんでした：unsupported file type [104 101 108 108]"
    }


def test_import_llm_unavailable(
    client: TestClient, admin: User, db: Session, fake_ollama: FakeOllamaClient, import_dir: Path
) -> None:
    """Ollama に接続できないときは 503。"""
    _write(import_dir, FILE_NAME)
    fake_ollama.unavailable = True

    response = client.post(
        IMPORTS_URL, json={"file_name": FILE_NAME, "model_name": "qwen"}, headers=JSON_HEADERS
    )

    assert response.status_code == 503
    assert response.json() == OLLAMA_UNAVAILABLE
    assert _audit_rows(db) == []


def test_import_llm_file_read_error(
    client: TestClient,
    admin: User,
    fake_ollama: FakeOllamaClient,
    import_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ファイルを読めなかったとき（一覧に出たあとに消されたなど）は 400。"""
    _write(import_dir, FILE_NAME)

    def fail(path: Path) -> str:
        raise PermissionError(path)

    monkeypatch.setattr(llm_imports_service, "sha256_of_file", fail)

    response = client.post(
        IMPORTS_URL, json={"file_name": FILE_NAME, "model_name": "qwen"}, headers=JSON_HEADERS
    )

    assert response.status_code == 400
    assert response.json() == {"detail": f"ファイルを読めませんでした：{FILE_NAME}"}
    assert fake_ollama.create_calls == []


def test_import_llm_push_read_error(
    client: TestClient, admin: User, fake_ollama: FakeOllamaClient, import_dir: Path
) -> None:
    """blob を送っている途中でファイルを読めなくなったときも 400。モデルは作らない。"""
    _write(import_dir, FILE_NAME)
    fake_ollama.push_read_error = True

    response = client.post(
        IMPORTS_URL, json={"file_name": FILE_NAME, "model_name": "qwen"}, headers=JSON_HEADERS
    )

    assert response.status_code == 400
    assert response.json() == {"detail": f"ファイルを読めませんでした：{FILE_NAME}"}
    assert fake_ollama.create_calls == []


def test_import_llm_audit_failure(
    client: TestClient,
    admin: User,
    db: Session,
    fake_ollama: FakeOllamaClient,
    import_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """取り込んだあとに操作ログを記録できなければ、操作は失敗（500）。Ollama のモデルは残る。"""
    _write(import_dir, FILE_NAME)

    def broken_record(session: Session, actor: Any, action: Any, **kwargs: Any) -> AuditLog:
        # login_id が長すぎて、DB に保存できない行
        too_long = AuditActor(user_id=admin.id, login_id="x" * 100)
        return record_audit(session, too_long, action, **kwargs)

    monkeypatch.setattr(llm_models_service, "record_audit", broken_record)

    # TestClient は、サーバーの想定しない例外（500）をそのまま投げる
    with pytest.raises(DataError):
        client.post(
            IMPORTS_URL, json={"file_name": FILE_NAME, "model_name": "qwen"}, headers=JSON_HEADERS
        )

    assert [model.name for model in fake_ollama.models] == ["qwen:latest"]
    assert _audit_rows(db) == []


def test_import_llm_busy(
    client: TestClient, admin: User, fake_ollama: FakeOllamaClient, import_dir: Path
) -> None:
    """ほかの取り込みの途中なら、待たずに 409。終わったあとは取り込める。"""
    _write(import_dir, FILE_NAME)
    _write(import_dir, "other.gguf", b"other")
    wait = anyio.Event()
    fake_ollama.create_wait = wait
    results: dict[str, int] = {}

    def first() -> None:
        response = client.post(
            IMPORTS_URL,
            json={"file_name": FILE_NAME, "model_name": "first"},
            headers=JSON_HEADERS,
        )
        results["first"] = response.status_code

    thread = threading.Thread(target=first)
    thread.start()
    # 1 件目が create_model で待つまで待つ
    for _ in range(500):
        if fake_ollama.create_calls:
            break
        threading.Event().wait(0.01)
    assert fake_ollama.create_calls

    response = client.post(
        IMPORTS_URL, json={"file_name": "other.gguf", "model_name": "second"}, headers=JSON_HEADERS
    )

    assert response.status_code == 409
    assert response.json() == {
        "detail": "ほかの取り込みが進んでいます。終わってからもう一度試してください"
    }
    client.portal.call(wait.set)  # type: ignore[attr-defined]
    thread.join(timeout=10)
    assert results == {"first": 201}


# ---- DELETE /api/admin/llm-models/{name} ----


def test_delete_llm_model(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    allow_llm_model: LlmModelAllower,
    fake_ollama: FakeOllamaClient,
) -> None:
    """Ollama から消して 204。許可は残し、操作ログに許可していたプロジェクトの数を入れる。"""
    fake_ollama.models = [ollama_model("qwen2.5:0.5b"), ollama_model("gemma3:270m")]
    allow_llm_model(create_project(name="A"), "qwen2.5:0.5b")
    allow_llm_model(create_project(name="B"), "qwen2.5:0.5b")

    response = client.delete(f"{MODELS_URL}/qwen2.5:0.5b", headers=JSON_HEADERS)

    assert response.status_code == 204
    assert fake_ollama.delete_calls == ["qwen2.5:0.5b"]
    assert [model.name for model in fake_ollama.models] == ["gemma3:270m"]
    assert _audit_rows(db) == [
        ("admin.llm_model.delete", None, None, None, {"name": "qwen2.5:0.5b", "project_count": 2})
    ]
    # 許可は残る
    db.expire_all()
    assert db.scalars(select(ProjectLlmModel.model_name)).all() == ["qwen2.5:0.5b"] * 2


def test_delete_llm_model_with_slash(
    client: TestClient, admin: User, fake_ollama: FakeOllamaClient
) -> None:
    """名前に「/」を含むモデルも消せる。"""
    fake_ollama.models = [ollama_model("hf.co/user/model:Q4_K_M")]

    response = client.delete(f"{MODELS_URL}/hf.co/user/model:Q4_K_M", headers=JSON_HEADERS)

    assert response.status_code == 204
    assert fake_ollama.delete_calls == ["hf.co/user/model:Q4_K_M"]


@pytest.mark.parametrize("name", ["ない:latest", "granite-embedding:278m"])
def test_delete_llm_model_not_found(
    client: TestClient, admin: User, db: Session, fake_ollama: FakeOllamaClient, name: str
) -> None:
    """LLM の一覧にないモデル（埋め込み専用も）は 404。Ollama で消さない。"""
    fake_ollama.models = [ollama_model("qwen2.5:0.5b")]
    fake_ollama.other_model_names = {"granite-embedding:278m"}

    response = client.delete(f"{MODELS_URL}/{name}", headers=JSON_HEADERS)

    assert response.status_code == 404
    assert response.json() == {"detail": f"LLM がありません：{name}"}
    assert fake_ollama.delete_calls == []
    assert _audit_rows(db) == []


def test_delete_llm_model_ollama_not_found(
    client: TestClient, admin: User, db: Session, fake_ollama: FakeOllamaClient
) -> None:
    """一覧のあとに消されていて、Ollama が 404 を返したときも 404。"""
    fake_ollama.models = [ollama_model("qwen2.5:0.5b")]
    fake_ollama.delete_not_found = True

    response = client.delete(f"{MODELS_URL}/qwen2.5:0.5b", headers=JSON_HEADERS)

    assert response.status_code == 404
    assert response.json() == {"detail": "LLM がありません：qwen2.5:0.5b"}
    assert _audit_rows(db) == []


def test_delete_llm_model_unavailable(
    client: TestClient, admin: User, fake_ollama: FakeOllamaClient
) -> None:
    """Ollama に接続できないときは 503。"""
    fake_ollama.unavailable = True

    response = client.delete(f"{MODELS_URL}/qwen2.5:0.5b", headers=JSON_HEADERS)

    assert response.status_code == 503
    assert response.json() == OLLAMA_UNAVAILABLE
