"""操作ログ（24_api_usage_audit.md の「3.」「4.」、34_data_usage_audit.md）のテスト。

- 「4.」の操作ごとに1行が足されること（action・project_id・target・detail）
- 失敗した操作で記録されないこと、ログインの失敗が記録されること
- パスワード・本文・プロンプト・タイトルが detail に入らないこと、変わらない変更で記録されないこと
- 一覧の絞り込み・ページ分け・権限
"""

import json
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import DataError
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models import AuditLog, Conversation, KnowledgeBase, Project, ProjectMember, User
from app.services import admin_projects as admin_projects_service
from app.services import auth as auth_service
from app.services import conversations as conversations_service
from app.services.audit import AuditActor, record_audit
from tests.conftest import (
    JSON_HEADERS,
    TEST_IMAGE_MODEL,
    TEST_LLM_MODEL,
    TEST_LORA,
    TEST_PASSWORD,
    LlmModelAllower,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    allow_image_model,
    allow_lora,
    assign_knowledge_base,
    login_as,
    make_conversation,
    make_document,
    make_generation,
    make_knowledge_base,
)
from tests.fake_comfyui import FakeComfyUIClient
from tests.fake_ollama import FakeOllamaClient, ollama_model

URL = "/api/admin/audit-logs"
SECRET_CONTENT = "ひみつの本文-XYZ"


def audit_rows(db: Session) -> list[AuditLog]:
    """操作ログの行を、古い順に DB から読み直して返す。"""
    db.expire_all()
    return list(db.scalars(select(AuditLog).order_by(AuditLog.id)))


def summary(row: AuditLog) -> tuple[Any, ...]:
    """確かめる列（action・project_id・target_type・target_id・detail）。"""
    return (row.action, row.project_id, row.target_type, row.target_id, row.detail)


def actions_after(db: Session, start: int) -> list[AuditLog]:
    """start 番目より後に足された行（準備で足された行を除くため）。"""
    return audit_rows(db)[start:]


def assert_not_in_detail(db: Session, *values: str) -> None:
    """操作ログの detail に、values のどれも入っていないこと。"""
    for row in audit_rows(db):
        dumped = json.dumps(row.detail, ensure_ascii=False)
        for value in values:
            assert value not in dumped


# ---- 認証 ----


def test_login_and_logout(client: TestClient, db: Session, create_user: UserFactory) -> None:
    """ログイン・ログアウトを記録する。detail は {}。パスワードは入れない。"""
    user = create_user(login_id="taro")
    login_as(client, "taro")
    response = client.post("/api/auth/logout", headers=JSON_HEADERS)
    assert response.status_code == 204

    rows = audit_rows(db)
    assert [(r.action, r.user_id, r.login_id, r.detail) for r in rows] == [
        ("auth.login", user.id, "taro", {}),
        ("auth.logout", user.id, "taro", {}),
    ]
    assert all(r.project_id is None and r.target_type is None for r in rows)
    assert_not_in_detail(db, TEST_PASSWORD)


def test_logout_without_session_is_not_recorded(client: TestClient, db: Session) -> None:
    """ログインしていないログアウト（204）は記録しない。"""
    response = client.post("/api/auth/logout", headers=JSON_HEADERS)

    assert response.status_code == 204
    assert audit_rows(db) == []


@pytest.mark.parametrize(
    ("login_id", "password", "is_active", "expected_user", "reason"),
    [
        # ログイン ID がない
        ("nobody", TEST_PASSWORD, True, False, "invalid_credentials"),
        # パスワードが違う（ユーザーはいる）
        ("taro", "wrong-password", True, True, "invalid_credentials"),
        # 無効なユーザー（パスワードは合っている）
        ("taro", TEST_PASSWORD, False, True, "inactive"),
        # 無効なユーザーで、パスワードも違う
        ("taro", "wrong-password", False, True, "invalid_credentials"),
    ],
)
def test_login_failed_is_recorded(
    client: TestClient,
    db: Session,
    create_user: UserFactory,
    login_id: str,
    password: str,
    is_active: bool,
    expected_user: bool,
    reason: str,
) -> None:
    """ログインの失敗は、記録してから 401 を返す。ユーザーがいれば user_id を入れる。"""
    user = create_user(login_id="taro", is_active=is_active)

    response = client.post("/api/auth/login", json={"login_id": login_id, "password": password})

    assert response.status_code == 401
    [row] = audit_rows(db)
    assert row.action == "auth.login_failed"
    assert row.login_id == login_id
    assert row.user_id == (user.id if expected_user else None)
    assert row.detail == {"reason": reason}
    assert_not_in_detail(db, password)


def test_login_failed_long_or_nul_login_id(client: TestClient, db: Session) -> None:
    """33 文字以上のログイン ID は先頭の 32 文字、NUL 文字は取り除いて記録する。"""
    long_id = "a" * 40
    for login_id in (long_id, "ab\x00cd"):
        response = client.post(
            "/api/auth/login", json={"login_id": login_id, "password": TEST_PASSWORD}
        )
        assert response.status_code == 401

    assert [(r.login_id, r.user_id) for r in audit_rows(db)] == [
        ("a" * 32, None),
        ("abcd", None),
    ]


def test_password_change(client: TestClient, db: Session, create_user: UserFactory) -> None:
    """自分のパスワードの変更を記録する（パスワードは入れない）。失敗（400）は記録しない。"""
    create_user(login_id="taro")
    login_as(client, "taro")
    start = len(audit_rows(db))

    wrong = client.put(
        "/api/auth/password",
        json={"current_password": "wrong-password", "new_password": "new-password-1"},
    )
    assert wrong.status_code == 400
    assert actions_after(db, start) == []

    response = client.put(
        "/api/auth/password",
        json={"current_password": TEST_PASSWORD, "new_password": "new-password-1"},
    )
    assert response.status_code == 204
    [row] = actions_after(db, start)
    assert summary(row) == ("auth.password_change", None, None, None, {})
    assert_not_in_detail(db, TEST_PASSWORD, "new-password-1")


# ---- 管理者の操作：ユーザー ----


def test_admin_user_create_and_update(client: TestClient, db: Session, admin: User) -> None:
    """ユーザーの作成・変更を記録する。変更は、値が今と違う項目だけ。パスワードは入れない。"""
    start = len(audit_rows(db))
    created = client.post(
        "/api/admin/users",
        json={
            "login_id": "hanako",
            "display_name": "花子",
            "password": "hanako-pass-1",
            "role": "user",
        },
    )
    assert created.status_code == 201
    user_id = created.json()["id"]

    # 同じ値の display_name と、違う role
    changed = client.patch(
        f"/api/admin/users/{user_id}", json={"display_name": "花子", "role": "admin"}
    )
    assert changed.status_code == 200
    # パスワードの再設定
    reset = client.patch(f"/api/admin/users/{user_id}", json={"password": "reset-pass-1"})
    assert reset.status_code == 200
    # 何も変わらない変更は記録しない
    same = client.patch(
        f"/api/admin/users/{user_id}", json={"display_name": "花子", "is_active": True}
    )
    assert same.status_code == 200

    rows = actions_after(db, start)
    assert [summary(r) for r in rows] == [
        (
            "admin.user.create",
            None,
            "user",
            user_id,
            {"login_id": "hanako", "display_name": "花子", "role": "user"},
        ),
        ("admin.user.update", None, "user", user_id, {"role": "admin"}),
        ("admin.user.update", None, "user", user_id, {"password_reset": True}),
    ]
    assert all(r.user_id == admin.id and r.login_id == "admin" for r in rows)
    assert_not_in_detail(db, "hanako-pass-1", "reset-pass-1")


def test_admin_user_failed_operations_are_not_recorded(
    client: TestClient, db: Session, admin: User, create_user: UserFactory
) -> None:
    """失敗した作成（409）・変更（400・404・422）は記録しない。"""
    create_user(login_id="taro")
    start = len(audit_rows(db))

    taken = client.post(
        "/api/admin/users",
        json={
            "login_id": "taro",
            "display_name": "太郎",
            "password": "taro-pass-1",
            "role": "user",
        },
    )
    self_lockout = client.patch(f"/api/admin/users/{admin.id}", json={"is_active": False})
    not_found = client.patch("/api/admin/users/9999", json={"display_name": "x"})
    invalid = client.patch(f"/api/admin/users/{admin.id}", json={"display_name": ""})

    assert [r.status_code for r in (taken, self_lockout, not_found, invalid)] == [
        409,
        400,
        404,
        422,
    ]
    assert actions_after(db, start) == []


# ---- 管理者の操作：プロジェクト・メンバー ----


def test_admin_project_create_update_and_members(
    client: TestClient, db: Session, admin: User, create_user: UserFactory
) -> None:
    """プロジェクトの作成・変更（アーカイブを含む）、メンバーの追加・外すを記録する。"""
    member = create_user(login_id="taro")
    start = len(audit_rows(db))

    created = client.post(
        "/api/admin/projects",
        json={
            "name": "企画",
            "description": "説明",
            "features": {"chat": True, "image": False, "rag": False},
        },
    )
    assert created.status_code == 201
    project_id = created.json()["id"]

    # features は、送った機能のうち値が変わったものだけ
    updated = client.patch(
        f"/api/admin/projects/{project_id}",
        json={
            "name": "企画",
            "features": {"chat": True, "image": True, "image_search": True, "model3d": True},
        },
    )
    archived = client.patch(f"/api/admin/projects/{project_id}", json={"is_archived": True})
    unchanged = client.patch(
        f"/api/admin/projects/{project_id}",
        json={"description": "説明", "features": {"rag": False}},
    )
    added = client.post(f"/api/admin/projects/{project_id}/members", json={"user_id": member.id})
    duplicated = client.post(
        f"/api/admin/projects/{project_id}/members", json={"user_id": member.id}
    )
    removed = client.delete(
        f"/api/admin/projects/{project_id}/members/{member.id}", headers=JSON_HEADERS
    )
    not_member = client.delete(
        f"/api/admin/projects/{project_id}/members/{member.id}", headers=JSON_HEADERS
    )

    assert [
        r.status_code
        for r in (updated, archived, unchanged, added, duplicated, removed, not_member)
    ] == [200, 200, 200, 201, 409, 204, 404]
    rows = actions_after(db, start)
    assert [summary(r) for r in rows] == [
        (
            "admin.project.create",
            project_id,
            "project",
            project_id,
            {
                "name": "企画",
                "description": "説明",
                "features": {
                    "chat": True,
                    "image": False,
                    "rag": False,
                    "image_search": False,
                    "model3d": False,
                    "sound": False,
                    "voice": False,
                },
            },
        ),
        (
            "admin.project.update",
            project_id,
            "project",
            project_id,
            {"features": {"image": True, "image_search": True, "model3d": True}},
        ),
        ("admin.project.update", project_id, "project", project_id, {"is_archived": True}),
        ("admin.member.add", project_id, "user", member.id, {}),
        ("admin.member.remove", project_id, "user", member.id, {}),
    ]


def test_admin_project_name_taken_is_not_recorded(
    client: TestClient, db: Session, admin: User, create_project: ProjectFactory
) -> None:
    """名称が使われていて失敗した作成・変更（409）は記録しない。"""
    create_project(name="既存")
    other = create_project(name="別")
    start = len(audit_rows(db))

    created = client.post("/api/admin/projects", json={"name": "既存"})
    updated = client.patch(f"/api/admin/projects/{other.id}", json={"name": "既存"})

    assert (created.status_code, updated.status_code) == (409, 409)
    assert actions_after(db, start) == []


def test_admin_project_llm_models(
    client: TestClient,
    db: Session,
    admin: User,
    fake_ollama: FakeOllamaClient,
    create_project: ProjectFactory,
    allow_llm_model: LlmModelAllower,
) -> None:
    """利用できる LLM の設定を記録する（追加・削除）。どちらもなければ記録しない。"""
    project = create_project()
    allow_llm_model(project, "gemma3:270m")
    fake_ollama.models = [ollama_model("qwen2.5:0.5b"), ollama_model("llama3.2:1b")]
    url = f"/api/admin/projects/{project.id}/llm-models"
    start = len(audit_rows(db))

    changed = client.put(url, json={"names": ["qwen2.5:0.5b", "llama3.2:1b"]})
    same = client.put(url, json={"names": ["llama3.2:1b", "qwen2.5:0.5b"]})
    missing = client.put(url, json={"names": ["not-in-ollama:1b"]})

    assert [r.status_code for r in (changed, same, missing)] == [200, 200, 400]
    rows = actions_after(db, start)
    assert [summary(r) for r in rows] == [
        (
            "admin.project_llm_models.update",
            project.id,
            None,
            None,
            {"added": ["llama3.2:1b", "qwen2.5:0.5b"], "removed": ["gemma3:270m"]},
        )
    ]


def test_admin_project_image_models_and_loras(
    client: TestClient,
    db: Session,
    admin: User,
    fake_comfyui: FakeComfyUIClient,
    create_project: ProjectFactory,
) -> None:
    """利用できる画像生成モデル・LoRA の設定を記録する。どちらもなければ記録しない。"""
    project = create_project(image=True)
    allow_lora(db, project, "old.safetensors")
    fake_comfyui.checkpoints = [TEST_IMAGE_MODEL]
    fake_comfyui.loras = [TEST_LORA]
    start = len(audit_rows(db))

    models = client.put(
        f"/api/admin/projects/{project.id}/image-models", json={"names": [TEST_IMAGE_MODEL]}
    )
    models_same = client.put(
        f"/api/admin/projects/{project.id}/image-models", json={"names": [TEST_IMAGE_MODEL]}
    )
    loras = client.put(f"/api/admin/projects/{project.id}/loras", json={"names": [TEST_LORA]})

    assert [r.status_code for r in (models, models_same, loras)] == [200, 200, 200]
    assert [summary(r) for r in actions_after(db, start)] == [
        (
            "admin.project_image_models.update",
            project.id,
            None,
            None,
            {"added": [TEST_IMAGE_MODEL], "removed": []},
        ),
        (
            "admin.project_loras.update",
            project.id,
            None,
            None,
            {"added": [TEST_LORA], "removed": ["old.safetensors"]},
        ),
    ]


def test_admin_project_knowledge_bases(
    client: TestClient, db: Session, admin: User, create_project: ProjectFactory
) -> None:
    """利用できるナレッジの設定を記録する（ID）。どちらもなければ・失敗（400）なら記録しない。"""
    project = create_project(rag=True)
    old = make_knowledge_base(db, name="古い")
    new = make_knowledge_base(db, name="新しい")
    assign_knowledge_base(db, project, old)
    url = f"/api/admin/projects/{project.id}/knowledge-bases"
    start = len(audit_rows(db))

    changed = client.put(url, json={"knowledge_base_ids": [new.id]})
    same = client.put(url, json={"knowledge_base_ids": [new.id]})
    missing = client.put(url, json={"knowledge_base_ids": [9999]})

    assert [r.status_code for r in (changed, same, missing)] == [200, 200, 400]
    assert [summary(r) for r in actions_after(db, start)] == [
        (
            "admin.project_knowledge_bases.update",
            project.id,
            None,
            None,
            {"added": [new.id], "removed": [old.id]},
        )
    ]


# ---- 管理者の操作：ナレッジ・文書 ----


def test_admin_knowledge_base_and_documents(client: TestClient, db: Session, admin: User) -> None:
    """ナレッジの作成・変更、文書の登録・削除・やり直しを記録する。文書の本文は入れない。"""
    start = len(audit_rows(db))
    created = client.post(
        "/api/admin/knowledge-bases", json={"name": "社内規程", "description": "規程集"}
    )
    assert created.status_code == 201
    kb_id = created.json()["id"]
    updated = client.patch(
        f"/api/admin/knowledge-bases/{kb_id}", json={"name": "社内規程", "is_archived": True}
    )
    unchanged = client.patch(f"/api/admin/knowledge-bases/{kb_id}", json={"description": "規程集"})
    document = client.post(
        f"/api/admin/knowledge-bases/{kb_id}/documents",
        json={"name": "経費.md", "content": SECRET_CONTENT},
    )
    taken = client.post(
        f"/api/admin/knowledge-bases/{kb_id}/documents",
        json={"name": "経費.md", "content": SECRET_CONTENT},
    )
    assert [r.status_code for r in (updated, unchanged, document, taken)] == [200, 200, 201, 409]
    document_id = document.json()["id"]

    # やり直しは error の文書だけ（pending は 409 で記録しない）
    not_retryable = client.post(
        f"/api/admin/knowledge-bases/{kb_id}/documents/{document_id}/retry", json={}
    )
    kb = db.get(KnowledgeBase, kb_id)
    assert kb is not None
    errored = make_document(
        db,
        kb,
        admin,
        name="エラー.md",
        status="error",
        error_message="失敗",
    )
    retried = client.post(
        f"/api/admin/knowledge-bases/{kb_id}/documents/{errored.id}/retry", json={}
    )
    deleted = client.delete(
        f"/api/admin/knowledge-bases/{kb_id}/documents/{document_id}", headers=JSON_HEADERS
    )
    assert [r.status_code for r in (not_retryable, retried, deleted)] == [409, 200, 204]

    assert [summary(r) for r in actions_after(db, start)] == [
        (
            "admin.knowledge_base.create",
            None,
            "knowledge_base",
            kb_id,
            {"name": "社内規程", "description": "規程集"},
        ),
        ("admin.knowledge_base.update", None, "knowledge_base", kb_id, {"is_archived": True}),
        (
            "admin.document.create",
            None,
            "document",
            document_id,
            {"knowledge_base_id": kb_id, "name": "経費.md"},
        ),
        ("admin.document.retry", None, "document", errored.id, {"knowledge_base_id": kb_id}),
        (
            "admin.document.delete",
            None,
            "document",
            document_id,
            {"knowledge_base_id": kb_id, "name": "経費.md"},
        ),
    ]
    assert_not_in_detail(db, SECRET_CONTENT)


# ---- チャット・RAG ----


@pytest.fixture
def chat_project(
    create_project: ProjectFactory,
    add_member: MemberFactory,
    allow_llm_model: LlmModelAllower,
    member: User,
) -> Project:
    """チャットが有効で、member が参加し、TEST_LLM_MODEL を許可したプロジェクト。"""
    project = create_project(chat=True)
    add_member(project, member)
    allow_llm_model(project, TEST_LLM_MODEL)
    return project


def test_chat_conversation_operations(
    client: TestClient,
    db: Session,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    member: User,
    chat_project: Project,
) -> None:
    """チャットの会話の作成・タイトルの変更・送信・削除を記録する。タイトル・本文は入れない。"""
    base = f"/api/projects/{chat_project.id}/conversations"
    start = len(audit_rows(db))

    created = client.post(base, json={})
    assert created.status_code == 201
    conversation_id = created.json()["id"]
    renamed = client.patch(f"{base}/{conversation_id}", json={"title": "ひみつのタイトル"})
    sent = client.post(
        f"{base}/{conversation_id}/messages",
        json={"content": SECRET_CONTENT, "model": TEST_LLM_MODEL},
    )
    # 許可していないモデル（400）は記録しない
    not_allowed = client.post(
        f"{base}/{conversation_id}/messages",
        json={"content": SECRET_CONTENT, "model": "other:1b"},
    )
    deleted = client.delete(f"{base}/{conversation_id}", headers=JSON_HEADERS)
    # 削除した会話（404）は記録しない
    not_found = client.patch(f"{base}/{conversation_id}", json={"title": "x"})

    assert [r.status_code for r in (renamed, sent, not_allowed, deleted, not_found)] == [
        200,
        200,
        400,
        204,
        404,
    ]
    rows = actions_after(db, start)
    p, c = chat_project.id, conversation_id
    assert [summary(r) for r in rows] == [
        ("chat.conversation.create", p, "conversation", c, {}),
        ("chat.conversation.update", p, "conversation", c, {}),
        ("chat.message.send", p, "conversation", c, {"model": TEST_LLM_MODEL}),
        ("chat.conversation.delete", p, "conversation", c, {}),
    ]
    assert all(r.user_id == member.id for r in rows)
    assert_not_in_detail(db, SECRET_CONTENT, "ひみつのタイトル")


def test_chat_send_is_recorded_even_if_reply_fails(
    client: TestClient,
    db: Session,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    member: User,
    chat_project: Project,
) -> None:
    """応答がエラーになっても、送信の記録は残る（ユーザーのメッセージを保存するときに記録する）。"""
    conversation = make_conversation(db, chat_project, member)
    fake_ollama.unavailable = True
    start = len(audit_rows(db))

    response = client.post(
        f"/api/projects/{chat_project.id}/conversations/{conversation.id}/messages",
        json={"content": "こんにちは", "model": TEST_LLM_MODEL},
    )

    assert response.status_code == 200
    assert '"type":"error"' in response.text
    assert [r.action for r in actions_after(db, start)] == ["chat.message.send"]


def test_rag_conversation_operations(
    client: TestClient,
    db: Session,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    member: User,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    allow_llm_model: LlmModelAllower,
) -> None:
    """RAG の会話の作成・タイトルの変更・送信・削除を記録する（ナレッジの ID を入れる）。"""
    project = create_project(chat=False, rag=True)
    add_member(project, member)
    allow_llm_model(project, TEST_LLM_MODEL)
    kb = make_knowledge_base(db)
    assign_knowledge_base(db, project, kb)
    base = f"/api/projects/{project.id}/rag/conversations"
    start = len(audit_rows(db))

    created = client.post(base, json={"knowledge_base_id": kb.id})
    assert created.status_code == 201
    conversation_id = created.json()["id"]
    renamed = client.patch(f"{base}/{conversation_id}", json={"title": "ひみつのタイトル"})
    sent = client.post(
        f"{base}/{conversation_id}/messages",
        json={"content": SECRET_CONTENT, "model": TEST_LLM_MODEL},
    )
    deleted = client.delete(f"{base}/{conversation_id}", headers=JSON_HEADERS)
    # 使えないナレッジ（400）での作成は記録しない
    unavailable = client.post(base, json={"knowledge_base_id": 9999})

    assert [r.status_code for r in (renamed, sent, deleted, unavailable)] == [200, 200, 204, 400]
    p, c = project.id, conversation_id
    assert [summary(r) for r in actions_after(db, start)] == [
        ("rag.conversation.create", p, "conversation", c, {"knowledge_base_id": kb.id}),
        ("rag.conversation.update", p, "conversation", c, {}),
        (
            "rag.message.send",
            p,
            "conversation",
            c,
            {"model": TEST_LLM_MODEL, "knowledge_base_id": kb.id},
        ),
        ("rag.conversation.delete", p, "conversation", c, {}),
    ]
    assert_not_in_detail(db, SECRET_CONTENT, "ひみつのタイトル")


# ---- 画像生成 ----


def test_image_generation_operations(
    client: TestClient,
    db: Session,
    session_token: str,
    member: User,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    fake_comfyui: FakeComfyUIClient,
) -> None:
    """生成の作成・取り消し・削除を記録する。プロンプトは入れない。失敗（409）は記録しない。"""
    project = create_project(image=True)
    add_member(project, member)
    allow_image_model(db, project, TEST_IMAGE_MODEL)
    allow_lora(db, project, TEST_LORA)
    base = f"/api/projects/{project.id}/image-generations"
    body = {
        "prompt": SECRET_CONTENT,
        "negative_prompt": "ひみつのネガティブ",
        "model": TEST_IMAGE_MODEL,
        "loras": [{"name": TEST_LORA, "strength": 1.0}],
        "width": 512,
        "height": 512,
        "sampler": "lcm",
        "steps": 4,
        "cfg": 1.5,
        "seed": None,
        "batch_size": 2,
    }
    completed = make_generation(db, project, member, status="completed")
    start = len(audit_rows(db))

    created = client.post(base, json=body)
    assert created.status_code == 201
    generation_id = created.json()["id"]
    canceled = client.post(f"{base}/{generation_id}/cancel", json={})
    not_cancelable = client.post(f"{base}/{completed.id}/cancel", json={})
    deleted = client.delete(f"{base}/{completed.id}", headers=JSON_HEADERS)

    assert [r.status_code for r in (canceled, not_cancelable, deleted)] == [200, 409, 204]
    p = project.id
    assert [summary(r) for r in actions_after(db, start)] == [
        (
            "image.generation.create",
            p,
            "image_generation",
            generation_id,
            {"model": TEST_IMAGE_MODEL, "loras": [TEST_LORA], "batch_size": 2},
        ),
        ("image.generation.cancel", p, "image_generation", generation_id, {}),
        ("image.generation.delete", p, "image_generation", completed.id, {}),
    ]
    assert_not_in_detail(db, SECRET_CONTENT, "ひみつのネガティブ")


def test_record_audit_failure_fails_operation(
    client: TestClient, db: Session, admin: User, monkeypatch: pytest.MonkeyPatch
) -> None:
    """記録を足せない（DB のエラー）ときは、操作も失敗にする（操作の変更も残らない）。"""

    def broken_record(session: Session, actor: Any, action: Any, **kwargs: Any) -> AuditLog:
        # login_id が長すぎて、DB に保存できない行
        too_long = AuditActor(user_id=admin.id, login_id="x" * 100)
        return record_audit(session, too_long, action, **kwargs)

    monkeypatch.setattr(admin_projects_service, "record_audit", broken_record)

    # TestClient は、サーバーの想定しない例外（500）をそのまま投げる
    with pytest.raises(DataError):
        client.post("/api/admin/projects", json={"name": "記録できない"})

    assert db.scalars(select(Project).where(Project.name == "記録できない")).all() == []
    assert [r.action for r in audit_rows(db)] == ["auth.login"]


# ---- 一覧 ----


def _add_log(
    db: Session,
    actor: User | AuditActor,
    action: Any,
    created_at: datetime,
    project_id: int | None = None,
) -> AuditLog:
    row = record_audit(db, actor, action, project_id=project_id)
    row.created_at = created_at
    db.commit()
    return row


@pytest.fixture
def logs(
    db: Session, admin: User, create_user: UserFactory, create_project: ProjectFactory
) -> dict[str, Any]:
    """一覧のテストに使う操作ログ（admin のログインの記録のあとに足す）。"""
    taro = create_user(login_id="taro", display_name="太郎")
    project = create_project(name="企画")
    other_project = create_project(name="開発")
    base = datetime(2026, 11, 1, tzinfo=UTC)
    rows = [
        _add_log(db, admin, "admin.project.update", base, project.id),
        _add_log(db, taro, "chat.message.send", base + timedelta(days=1), project.id),
        _add_log(db, taro, "image.generation.create", base + timedelta(days=2), other_project.id),
        _add_log(db, taro, "auth.login", base + timedelta(days=3)),
        _add_log(db, admin, "admin.user.update", base + timedelta(days=4)),
    ]
    return {"rows": rows, "taro": taro, "project": project, "base": base}


def _ids(response: Any) -> list[int]:
    assert response.status_code == 200, response.text
    return [item["id"] for item in response.json()]


def test_list_audit_logs(client: TestClient, db: Session, logs: dict[str, Any]) -> None:
    """新しい順に返す。display_name・project_name は今の値。"""
    taro: User = logs["taro"]
    project: Project = logs["project"]
    # 表示名・名前を変えると、一覧には今の値が出る（login_id はその時の値のまま）
    taro.display_name = "山田太郎"
    project.name = "企画（新）"
    db.commit()

    response = client.get(URL)

    assert response.status_code == 200
    body = response.json()
    assert [item["action"] for item in body] == [
        "admin.user.update",
        "auth.login",
        "image.generation.create",
        "chat.message.send",
        "admin.project.update",
        # admin フィクスチャのログイン
        "auth.login",
    ]
    send = body[3]
    assert datetime.fromisoformat(send.pop("created_at")) == datetime(2026, 11, 2, tzinfo=UTC)
    assert send == {
        "id": logs["rows"][1].id,
        "user_id": taro.id,
        "login_id": "taro",
        "display_name": "山田太郎",
        "action": "chat.message.send",
        "project_id": project.id,
        "project_name": "企画（新）",
        "target_type": None,
        "target_id": None,
        "detail": {},
    }
    # プロジェクトに関わらない操作では project_name は null
    assert body[0]["project_id"] is None
    assert body[0]["project_name"] is None


def test_list_audit_logs_login_failed_without_user(
    client: TestClient, db: Session, admin: User
) -> None:
    """ユーザーがいないログインの失敗は、user_id・display_name が null。"""
    client.post("/api/auth/login", json={"login_id": "nobody", "password": "x"})
    login_as(client, "admin")

    body = client.get(URL, params={"action": "auth.login_failed"}).json()

    assert [(i["user_id"], i["login_id"], i["display_name"]) for i in body] == [
        (None, "nobody", None)
    ]


def test_list_audit_logs_filters(client: TestClient, logs: dict[str, Any]) -> None:
    """期間（from を含み to を含まない）・ユーザー・action の前方一致・プロジェクトで絞り込む。"""
    rows: list[AuditLog] = logs["rows"]
    base: datetime = logs["base"]

    period = client.get(
        URL,
        params={
            "from": (base + timedelta(days=1)).isoformat(),
            "to": (base + timedelta(days=3)).isoformat(),
        },
    )
    assert _ids(period) == [rows[2].id, rows[1].id]
    only_from = client.get(URL, params={"from": (base + timedelta(days=3)).isoformat()})
    # admin フィクスチャのログイン（今の日時。ID はいちばん小さい）も含む
    assert _ids(only_from) == [rows[4].id, rows[3].id, rows[0].id - 1]
    only_to = client.get(URL, params={"to": (base + timedelta(days=1)).isoformat()})
    assert _ids(only_to) == [rows[0].id]

    by_user = client.get(URL, params={"user_id": logs["taro"].id})
    assert _ids(by_user) == [rows[3].id, rows[2].id, rows[1].id]
    by_action = client.get(URL, params={"action": "admin."})
    assert _ids(by_action) == [rows[4].id, rows[0].id]
    by_project = client.get(URL, params={"project_id": logs["project"].id})
    assert _ids(by_project) == [rows[1].id, rows[0].id]
    combined = client.get(URL, params={"user_id": logs["taro"].id, "action": "chat."})
    assert _ids(combined) == [rows[1].id]


def test_list_audit_logs_action_prefix_is_literal(
    client: TestClient, db: Session, admin: User
) -> None:
    """action の _ や % は、文字そのものとして前方一致で比べる。"""
    client.post("/api/auth/login", json={"login_id": "nobody", "password": "x"})
    login_as(client, "admin")

    login_underscore = client.get(URL, params={"action": "auth.login_"}).json()
    percent = client.get(URL, params={"action": "%"}).json()

    assert [item["action"] for item in login_underscore] == ["auth.login_failed"]
    assert percent == []


def test_list_audit_logs_paging(client: TestClient, logs: dict[str, Any]) -> None:
    """before_id より小さい ID の行を、limit 行まで返す。"""
    rows: list[AuditLog] = logs["rows"]

    first = client.get(URL, params={"limit": 2})
    assert _ids(first) == [rows[4].id, rows[3].id]
    second = client.get(URL, params={"limit": 2, "before_id": rows[3].id})
    assert _ids(second) == [rows[2].id, rows[1].id]
    last = client.get(URL, params={"limit": 2, "before_id": rows[1].id})
    # 最後は admin フィクスチャのログイン
    assert _ids(last) == [rows[0].id, rows[0].id - 1]


def test_list_audit_logs_default_limit(client: TestClient, db: Session, admin: User) -> None:
    """limit の既定は 100。最大 200 まで指定できる。"""
    for _ in range(150):
        record_audit(db, admin, "auth.login")
    db.commit()

    assert len(client.get(URL).json()) == 100
    assert len(client.get(URL, params={"limit": 200}).json()) == 151


@pytest.mark.parametrize(
    "params",
    [
        {"limit": 0},
        {"limit": 201},
        {"before_id": 0},
        {"user_id": 2**63},
        {"project_id": "x"},
        {"action": "a" * 65},
        {"action": "auth\x00"},
        # タイムゾーンのない日時
        {"from": "2026-11-01T00:00:00"},
        # from が to と同じ・あと
        {"from": "2026-11-02T00:00:00Z", "to": "2026-11-02T00:00:00Z"},
        {"from": "2026-11-03T00:00:00Z", "to": "2026-11-02T00:00:00Z"},
        # 400 日より長い
        {"from": "2025-01-01T00:00:00Z", "to": "2026-02-05T00:00:01Z"},
    ],
)
def test_list_audit_logs_invalid_query(
    client: TestClient, admin: User, params: dict[str, Any]
) -> None:
    """問い合わせの項目が正しくなければ 422。"""
    response = client.get(URL, params=params)

    assert response.status_code == 422, response.text
    assert isinstance(response.json()["detail"], list)


def test_list_audit_logs_period_400_days_is_allowed(client: TestClient, admin: User) -> None:
    """期間がちょうど 400 日なら使える。"""
    response = client.get(
        URL, params={"from": "2025-01-01T00:00:00Z", "to": "2026-02-05T00:00:00Z"}
    )

    assert response.status_code == 200


def test_list_audit_logs_requires_admin(
    client: TestClient, db: Session, create_user: UserFactory
) -> None:
    """一般ユーザーは 403、ログインしていなければ 401。"""
    assert client.get(URL).status_code == 401
    create_user(login_id="taro")
    login_as(client, "taro")

    response = client.get(URL)

    assert response.status_code == 403
    assert response.json() == {"detail": "この操作をする権限がありません"}


def test_list_audit_logs_openapi_action_enum(client: TestClient) -> None:
    """問い合わせの項目の名前（from など）と、AuditLog の action の列挙。"""
    spec = client.get("/api/openapi.json").json()
    parameters = spec["paths"][URL]["get"]["parameters"]
    assert [p["name"] for p in parameters] == [
        "from",
        "to",
        "user_id",
        "action",
        "project_id",
        "before_id",
        "limit",
    ]
    schema = spec["components"]["schemas"]["AuditLog"]

    # 24_api_usage_audit.md の「4.」の 30 種類と、25_api_image_search.md の「7.」の 6 種類
    # （image_search.search は feature/7-image-search で足す）、
    # 26_api_model3d.md の「6.」の 3 種類、27_api_sound.md の「7.」の 3 種類、
    # 28_api_voice.md の「7.」の 3 種類、
    # 21_api_llm_chat.md の「9.」の 2 種類（LLM の取り込み・削除）
    assert len(schema["properties"]["action"]["enum"]) == 48
    assert "auth.login_failed" in schema["properties"]["action"]["enum"]
    assert "voice.generation.create" in schema["properties"]["action"]["enum"]


# ---- 同時のリクエストで、先にほかのリクエストが消していたとき ----


def test_concurrent_conversation_delete_is_recorded_once(
    db: Session, create_project: ProjectFactory, create_user: UserFactory
) -> None:
    """確かめたあとに、ほかのリクエストが先に会話を削除していたら、記録しない。"""
    user = create_user(login_id="taro")
    project = create_project(name="企画")
    conversation = make_conversation(db, project, user)
    actor = AuditActor.of(user)

    # ほかのリクエストが先に削除した（このセッションの会話の行は、削除の前の値のまま）
    with SessionLocal() as other:
        conversations_service.delete_conversation(
            other, actor, other.get(Conversation, conversation.id)
        )
    conversations_service.delete_conversation(db, actor, conversation)

    assert [r.action for r in audit_rows(db)] == ["chat.conversation.delete"]


def test_concurrent_member_remove_is_recorded_once(
    db: Session,
    create_project: ProjectFactory,
    create_user: UserFactory,
    add_member: MemberFactory,
) -> None:
    """確かめたあとに、ほかのリクエストが先にメンバーから外していたら、記録しない。"""
    user = create_user(login_id="taro")
    admin_user = create_user(login_id="admin1", role="admin")
    project = create_project(name="企画")
    member = add_member(project, user)
    actor = AuditActor.of(admin_user)
    # このセッションでは、メンバーの行を読んで確かめ終えている（行はこのセッションに残る。
    # セッションは行を弱い参照で持つため、変数に入れておく）
    assert db.get(ProjectMember, (project.id, user.id)) is member

    with SessionLocal() as other:
        admin_projects_service.remove_member(other, actor, other.get(Project, project.id), user.id)
    admin_projects_service.remove_member(db, actor, project, user.id)

    assert [r.action for r in audit_rows(db)] == ["admin.member.remove"]


def test_concurrent_logout_is_recorded_once(
    client: TestClient, db: Session, create_user: UserFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """有効なセッションと確かめたあとに、ほかのログアウトが先にセッションを消していたら、記録しない。"""
    user = create_user(login_id="taro")
    token = login_as(client, "taro")
    start = len(audit_rows(db))
    # ほかのログアウトが先にセッションを消した
    auth_service.delete_session(db, token)
    db.commit()
    # このリクエストでは、消される前に有効なセッションと確かめていた
    monkeypatch.setattr(auth_service, "_session_user", lambda _db, _token: user)

    auth_service.logout(db, token)

    assert actions_after(db, start) == []
