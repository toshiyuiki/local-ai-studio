"""ナレッジと文書の管理の API（/api/admin/knowledge-bases...）のテスト。22_api_rag.md の「3.」。"""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Document, DocumentChunk, KnowledgeBase, User
from tests.conftest import (
    FORBIDDEN,
    JSON_HEADERS,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    assign_knowledge_base,
    login_as,
    make_document,
    make_knowledge_base,
    parse_datetime,
)
from tests.fake_ollama import fake_embedding

KNOWLEDGE_BASE_NOT_FOUND = {"detail": "ナレッジが見つかりません"}
KNOWLEDGE_BASE_NAME_TAKEN = {"detail": "このナレッジ名はすでに使われています"}
DOCUMENT_NOT_FOUND = {"detail": "文書が見つかりません"}

# ---- 権限 ----

ENDPOINTS = [
    ("GET", "/api/admin/knowledge-bases", None),
    ("POST", "/api/admin/knowledge-bases", {"name": "社内規程"}),
    ("GET", "/api/admin/knowledge-bases/1", None),
    ("PATCH", "/api/admin/knowledge-bases/1", {"name": "社内規程"}),
    ("GET", "/api/admin/knowledge-bases/1/documents", None),
    ("POST", "/api/admin/knowledge-bases/1/documents", {"name": "a.md", "content": "本文"}),
    ("DELETE", "/api/admin/knowledge-bases/1/documents/1", None),
    ("POST", "/api/admin/knowledge-bases/1/documents/1/retry", {}),
    ("GET", "/api/admin/projects/1/knowledge-bases", None),
    ("PUT", "/api/admin/projects/1/knowledge-bases", {"knowledge_base_ids": []}),
]


@pytest.mark.parametrize(("method", "path", "body"), ENDPOINTS)
def test_general_user_forbidden(
    client: TestClient,
    db: Session,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    method: str,
    path: str,
    body: dict[str, object] | None,
) -> None:
    """一般ユーザーは、参加しているプロジェクトでも 403（データがあっても変わらない）。"""
    user = create_user()
    project = create_project(rag=True)
    add_member(project, user)
    kb = make_knowledge_base(db)
    make_document(db, kb, user, status="error")
    login_as(client, "yamada")

    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 403
    assert response.json() == FORBIDDEN
    # 何も変わっていない
    assert db.scalar(select(func.count()).select_from(KnowledgeBase)) == 1
    assert db.scalar(select(func.count()).select_from(Document)) == 1


@pytest.mark.parametrize(("method", "path", "body"), ENDPOINTS)
def test_not_logged_in(
    client: TestClient, method: str, path: str, body: dict[str, object] | None
) -> None:
    """ログインしていなければ 401。"""
    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 401


# ---- ナレッジの作成 ----


def test_create_knowledge_base(client: TestClient, admin: User, db: Session) -> None:
    """ナレッジを作る。件数は 0。"""
    response = client.post(
        "/api/admin/knowledge-bases",
        json={"name": "社内規程", "description": "就業規則・経費精算のルール"},
    )

    assert response.status_code == 201
    body = response.json()
    kb = db.get(KnowledgeBase, body["id"])
    assert kb is not None
    assert body == {
        "id": kb.id,
        "name": "社内規程",
        "description": "就業規則・経費精算のルール",
        "is_archived": False,
        "document_count": 0,
        "project_count": 0,
        "created_at": body["created_at"],
        "updated_at": body["created_at"],
    }
    assert parse_datetime(body["created_at"]) == kb.created_at


def test_create_knowledge_base_description_omitted(client: TestClient, admin: User) -> None:
    """説明を省略したら空。前後の空白は取り除かない。"""
    response = client.post("/api/admin/knowledge-bases", json={"name": " 規程 "})

    assert response.status_code == 201
    assert response.json()["name"] == " 規程 "
    assert response.json()["description"] == ""


def test_create_knowledge_base_name_taken(client: TestClient, admin: User, db: Session) -> None:
    """名称が使われていれば（アーカイブしたものも含む）409。"""
    make_knowledge_base(db, name="社内規程", is_archived=True)

    response = client.post("/api/admin/knowledge-bases", json={"name": "社内規程"})

    assert response.status_code == 409
    assert response.json() == KNOWLEDGE_BASE_NAME_TAKEN


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"name": ""},
        {"name": "a" * 101},
        {"name": "a\x00b"},
        {"name": None},
        {"name": "規程", "description": "a" * 1001},
        {"name": "規程", "description": "a\x00"},
        {"name": "規程", "description": None},
    ],
)
def test_create_knowledge_base_invalid(
    client: TestClient, admin: User, body: dict[str, object]
) -> None:
    """入力の規則に合わなければ 422。"""
    response = client.post("/api/admin/knowledge-bases", json=body)

    assert response.status_code == 422


def test_create_knowledge_base_max_length(client: TestClient, admin: User) -> None:
    """名称は 100 文字、説明は 1000 文字まで。"""
    response = client.post(
        "/api/admin/knowledge-bases", json={"name": "a" * 100, "description": "b" * 1000}
    )

    assert response.status_code == 201


# ---- ナレッジの一覧・取得 ----


def test_list_knowledge_bases_with_counts(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
) -> None:
    """ID の順に、アーカイブしたものも含めて返す。件数（文書・プロジェクト）を数える。"""
    first = make_knowledge_base(db, name="B")
    second = make_knowledge_base(db, name="A", is_archived=True)
    make_document(db, first, admin, name="1.md", status="ready")
    make_document(db, first, admin, name="2.md", status="error")
    make_document(db, first, admin, name="3.txt", status="pending")
    assign_knowledge_base(db, create_project(name="P1"), first)
    assign_knowledge_base(db, create_project(name="P2", is_archived=True), first)
    assign_knowledge_base(db, create_project(name="P3"), second)

    response = client.get("/api/admin/knowledge-bases")

    assert response.status_code == 200
    assert [
        (
            item["id"],
            item["name"],
            item["is_archived"],
            item["document_count"],
            item["project_count"],
        )
        for item in response.json()
    ] == [(first.id, "B", False, 3, 2), (second.id, "A", True, 0, 1)]


def test_get_knowledge_base(client: TestClient, admin: User, db: Session) -> None:
    """ナレッジの情報（アーカイブしたものも）。"""
    kb = make_knowledge_base(db, is_archived=True)
    make_document(db, kb, admin)

    response = client.get(f"/api/admin/knowledge-bases/{kb.id}")

    assert response.status_code == 200
    assert response.json()["is_archived"] is True
    assert response.json()["document_count"] == 1


def test_get_knowledge_base_not_found(client: TestClient, admin: User) -> None:
    """ナレッジがなければ 404。ID の範囲外は 422。"""
    assert client.get("/api/admin/knowledge-bases/999").json() == KNOWLEDGE_BASE_NOT_FOUND
    assert client.get("/api/admin/knowledge-bases/999").status_code == 404
    assert client.get("/api/admin/knowledge-bases/0").status_code == 422
    assert client.get(f"/api/admin/knowledge-bases/{2**63}").status_code == 422


# ---- ナレッジの変更 ----


def test_update_knowledge_base(client: TestClient, admin: User, db: Session) -> None:
    """送った項目だけを変え、updated_at を更新する。アーカイブもできる。"""
    kb = make_knowledge_base(db, name="旧", description="旧の説明")
    old_updated_at = kb.updated_at

    response = client.patch(
        f"/api/admin/knowledge-bases/{kb.id}", json={"name": "新", "is_archived": True}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "新"
    assert body["description"] == "旧の説明"
    assert body["is_archived"] is True
    assert parse_datetime(body["updated_at"]) > old_updated_at
    db.refresh(kb)
    assert (kb.name, kb.description, kb.is_archived) == ("新", "旧の説明", True)


def test_update_knowledge_base_empty_body(client: TestClient, admin: User, db: Session) -> None:
    """項目を送らなければ、updated_at も変えない。"""
    kb = make_knowledge_base(db)

    response = client.patch(f"/api/admin/knowledge-bases/{kb.id}", json={})

    assert response.status_code == 200
    assert parse_datetime(response.json()["updated_at"]) == kb.updated_at


def test_update_knowledge_base_keeps_counts(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """変更のレスポンスにも件数を入れる。"""
    kb = make_knowledge_base(db)
    make_document(db, kb, admin)
    assign_knowledge_base(db, create_project(), kb)

    response = client.patch(f"/api/admin/knowledge-bases/{kb.id}", json={"description": "新"})

    assert response.json()["document_count"] == 1
    assert response.json()["project_count"] == 1


def test_update_knowledge_base_name_taken(client: TestClient, admin: User, db: Session) -> None:
    """ほかのナレッジの名称なら 409。自分の今の名称は使える。"""
    kb = make_knowledge_base(db, name="A")
    make_knowledge_base(db, name="B", is_archived=True)

    taken = client.patch(f"/api/admin/knowledge-bases/{kb.id}", json={"name": "B"})
    same = client.patch(f"/api/admin/knowledge-bases/{kb.id}", json={"name": "A"})

    assert taken.status_code == 409
    assert taken.json() == KNOWLEDGE_BASE_NAME_TAKEN
    assert same.status_code == 200


@pytest.mark.parametrize(
    "body",
    [{"name": None}, {"description": None}, {"is_archived": None}, {"name": ""}, {"name": "\x00"}],
)
def test_update_knowledge_base_invalid(
    client: TestClient, admin: User, db: Session, body: dict[str, object]
) -> None:
    """null・規則に合わない値は 422。"""
    kb = make_knowledge_base(db)

    response = client.patch(f"/api/admin/knowledge-bases/{kb.id}", json=body)

    assert response.status_code == 422


def test_update_knowledge_base_not_found(client: TestClient, admin: User) -> None:
    """ナレッジがなければ 404。"""
    response = client.patch("/api/admin/knowledge-bases/999", json={"name": "x"})

    assert response.status_code == 404
    assert response.json() == KNOWLEDGE_BASE_NOT_FOUND


# ---- 文書の登録 ----


def _documents_path(kb: KnowledgeBase) -> str:
    return f"/api/admin/knowledge-bases/{kb.id}/documents"


def test_create_document(client: TestClient, admin: User, db: Session) -> None:
    """文書を pending で登録する。改行（CRLF・CR）は LF にそろえ、文字数はそろえた後で数える。"""
    kb = make_knowledge_base(db)
    old_kb_updated_at = kb.updated_at

    response = client.post(
        _documents_path(kb), json={"name": "就業規則.md", "content": "# 規則\r\n第1条\r第2条\n"}
    )

    assert response.status_code == 201
    body = response.json()
    document = db.get(Document, body["id"])
    assert document is not None
    assert body == {
        "id": document.id,
        "name": "就業規則.md",
        "char_count": 13,
        "chunk_count": 0,
        "status": "pending",
        "error_message": None,
        "created_at": body["created_at"],
        "updated_at": body["created_at"],
    }
    assert "content" not in body
    assert document.content == "# 規則\n第1条\n第2条\n"
    assert document.char_count == len(document.content)
    assert document.created_by == admin.id
    assert document.embedding_model is None
    # ナレッジの updated_at は変えない
    db.refresh(kb)
    assert kb.updated_at == old_kb_updated_at


@pytest.mark.parametrize("name", ["a.txt", "b.md", "C.TXT", "d.Md", "e.tar.md"])
def test_create_document_extensions(
    client: TestClient, admin: User, db: Session, name: str
) -> None:
    """末尾が .txt・.md なら登録できる（大文字・小文字は区別しない）。"""
    kb = make_knowledge_base(db)

    response = client.post(_documents_path(kb), json={"name": name, "content": "本文"})

    assert response.status_code == 201


@pytest.mark.parametrize("name", ["a.pdf", "a.md.pdf", "readme", "a.mdx", ".txt.docx"])
def test_create_document_unsupported_extension(
    client: TestClient, admin: User, db: Session, name: str
) -> None:
    """末尾が .txt・.md でなければ 400。"""
    kb = make_knowledge_base(db)

    response = client.post(_documents_path(kb), json={"name": name, "content": "本文"})

    assert response.status_code == 400
    assert response.json() == {"detail": "登録できるのは .txt と .md のファイルだけです"}


@pytest.mark.parametrize(
    "body",
    [
        {"name": "a.md"},
        {"content": "本文"},
        {"name": "", "content": "本文"},
        {"name": "a" * 198 + ".md", "content": "本文"},  # 201 文字
        {"name": "dir/a.md", "content": "本文"},
        {"name": "dir\\a.md", "content": "本文"},
        {"name": "a\x00.md", "content": "本文"},
        {"name": "a.md", "content": ""},
        {"name": "a.md", "content": " \n\r\n\t　"},
        {"name": "a.md", "content": "本\x00文"},
        {"name": "a.md", "content": "a" * 300_001},
        {"name": "a.md", "content": None},
    ],
)
def test_create_document_invalid(
    client: TestClient, admin: User, db: Session, body: dict[str, object]
) -> None:
    """入力の規則に合わなければ 422（空白・改行だけの本文、NUL、/ と \\ を含む名前など）。"""
    kb = make_knowledge_base(db)

    response = client.post(_documents_path(kb), json=body)

    assert response.status_code == 422
    assert db.scalar(select(func.count()).select_from(Document)) == 0


def test_create_document_max_length(client: TestClient, admin: User, db: Session) -> None:
    """名前は 200 文字、本文は 300,000 文字まで。"""
    kb = make_knowledge_base(db)

    response = client.post(
        _documents_path(kb), json={"name": "a" * 197 + ".md", "content": "あ" * 300_000}
    )

    assert response.status_code == 201
    assert response.json()["char_count"] == 300_000


def test_create_document_name_taken(client: TestClient, admin: User, db: Session) -> None:
    """同じナレッジに同じ名前の文書があれば 409。ほかのナレッジなら同じ名前でもよい。"""
    kb = make_knowledge_base(db, name="A")
    other = make_knowledge_base(db, name="B")
    make_document(db, kb, admin, name="規則.md")

    taken = client.post(_documents_path(kb), json={"name": "規則.md", "content": "本文"})
    elsewhere = client.post(_documents_path(other), json={"name": "規則.md", "content": "本文"})

    assert taken.status_code == 409
    assert taken.json() == {"detail": "同じ名前の文書がすでにあります"}
    assert elsewhere.status_code == 201


def test_create_document_archived_knowledge_base(
    client: TestClient, admin: User, db: Session
) -> None:
    """アーカイブしたナレッジにも登録できる。"""
    kb = make_knowledge_base(db, is_archived=True)

    response = client.post(_documents_path(kb), json={"name": "a.md", "content": "本文"})

    assert response.status_code == 201


def test_create_document_knowledge_base_not_found(client: TestClient, admin: User) -> None:
    """ナレッジがなければ 404。"""
    response = client.post(
        "/api/admin/knowledge-bases/999/documents", json={"name": "a.md", "content": "本文"}
    )

    assert response.status_code == 404
    assert response.json() == KNOWLEDGE_BASE_NOT_FOUND


def test_create_document_requires_json(client: TestClient, admin: User, db: Session) -> None:
    """JSON 以外（multipart など）は 415。"""
    kb = make_knowledge_base(db)

    response = client.post(_documents_path(kb), files={"file": ("a.md", b"body")})

    assert response.status_code == 415


# ---- 文書の一覧 ----


def test_list_documents(client: TestClient, admin: User, db: Session) -> None:
    """登録した順に返す。本文は含めない。ほかのナレッジの文書は含めない。"""
    kb = make_knowledge_base(db, name="A")
    other = make_knowledge_base(db, name="B")
    first = make_document(db, kb, admin, name="z.md")
    make_document(db, other, admin, name="other.md")
    second = make_document(
        db, kb, admin, name="a.md", status="error", error_message="Ollama に接続できません"
    )

    response = client.get(_documents_path(kb))

    assert response.status_code == 200
    body = response.json()
    assert [item["id"] for item in body] == [first.id, second.id]
    assert body[1]["status"] == "error"
    assert body[1]["error_message"] == "Ollama に接続できません"
    assert all("content" not in item for item in body)


def test_list_documents_knowledge_base_not_found(client: TestClient, admin: User) -> None:
    """ナレッジがなければ 404。"""
    response = client.get("/api/admin/knowledge-bases/999/documents")

    assert response.status_code == 404
    assert response.json() == KNOWLEDGE_BASE_NOT_FOUND


# ---- 文書の削除 ----


def test_delete_document_with_chunks(client: TestClient, admin: User, db: Session) -> None:
    """文書とチャンクを削除する。ほかの文書のチャンクは残る。"""
    kb = make_knowledge_base(db)
    document = make_document(db, kb, admin, name="a.md", status="ready")
    other = make_document(db, kb, admin, name="b.md", status="ready")
    for doc in (document, other):
        db.add_all(
            DocumentChunk(
                document_id=doc.id, chunk_index=i, content=f"{i}", embedding=fake_embedding(str(i))
            )
            for i in range(2)
        )
    db.commit()
    document_id, other_id = document.id, other.id

    response = client.delete(f"{_documents_path(kb)}/{document.id}", headers=JSON_HEADERS)

    assert response.status_code == 204
    db.expire_all()
    assert db.get(Document, document_id) is None
    assert db.scalars(select(DocumentChunk.document_id)).all() == [other_id, other_id]


def test_delete_document_processing(client: TestClient, admin: User, db: Session) -> None:
    """埋め込みの途中（processing）でも削除できる。"""
    kb = make_knowledge_base(db)
    document = make_document(db, kb, admin, status="processing")

    response = client.delete(f"{_documents_path(kb)}/{document.id}", headers=JSON_HEADERS)

    assert response.status_code == 204


def test_delete_document_of_other_knowledge_base(
    client: TestClient, admin: User, db: Session
) -> None:
    """ほかのナレッジの文書・ない文書は 404。ナレッジがなければ「ナレッジが見つかりません」。"""
    kb = make_knowledge_base(db, name="A")
    other = make_knowledge_base(db, name="B")
    document = make_document(db, other, admin)

    wrong = client.delete(f"{_documents_path(kb)}/{document.id}", headers=JSON_HEADERS)
    missing = client.delete(f"{_documents_path(kb)}/999", headers=JSON_HEADERS)
    no_kb = client.delete("/api/admin/knowledge-bases/999/documents/1", headers=JSON_HEADERS)

    assert wrong.status_code == 404
    assert wrong.json() == DOCUMENT_NOT_FOUND
    assert missing.json() == DOCUMENT_NOT_FOUND
    assert no_kb.status_code == 404
    assert no_kb.json() == KNOWLEDGE_BASE_NOT_FOUND
    db.expire_all()
    assert db.get(Document, document.id) is not None


# ---- やり直し ----


def test_retry_document(client: TestClient, admin: User, db: Session) -> None:
    """error の文書を pending に戻し、error_message を空にする。"""
    kb = make_knowledge_base(db)
    document = make_document(db, kb, admin, status="error", error_message="Ollama に接続できません")
    db.execute(
        Document.__table__.update()
        .where(Document.id == document.id)
        .values(updated_at=datetime.now(UTC) - timedelta(minutes=1))
    )
    db.commit()
    db.refresh(document)
    old_updated_at = document.updated_at

    response = client.post(f"{_documents_path(kb)}/{document.id}/retry", json={})

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "pending"
    assert body["error_message"] is None
    assert parse_datetime(body["updated_at"]) > old_updated_at
    db.refresh(document)
    assert (document.status, document.error_message) == ("pending", None)


@pytest.mark.parametrize("status", ["pending", "processing", "ready"])
def test_retry_document_not_error(
    client: TestClient, admin: User, db: Session, status: str
) -> None:
    """error 以外の文書は 409。"""
    kb = make_knowledge_base(db)
    document = make_document(db, kb, admin, status=status)

    response = client.post(f"{_documents_path(kb)}/{document.id}/retry", json={})

    assert response.status_code == 409
    assert response.json() == {"detail": "エラーになった文書だけやり直せます"}
    db.refresh(document)
    assert document.status == status


def test_retry_document_not_found(client: TestClient, admin: User, db: Session) -> None:
    """ほかのナレッジの文書は 404。"""
    kb = make_knowledge_base(db, name="A")
    other = make_knowledge_base(db, name="B")
    document = make_document(db, other, admin, status="error")

    response = client.post(f"{_documents_path(kb)}/{document.id}/retry", json={})

    assert response.status_code == 404
    assert response.json() == DOCUMENT_NOT_FOUND
