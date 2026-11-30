"""会話の API（/api/projects/{project_id}/conversations...）のテスト。

送信（.../messages）は test_chat_messages.py。
"""

from datetime import UTC, datetime, timedelta

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Conversation, Message, Project, User
from app.services.conversations import make_title
from tests.conftest import (
    CHAT_DISABLED,
    CONVERSATION_NOT_FOUND,
    JSON_HEADERS,
    PROJECT_NOT_FOUND,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    login_as,
    make_conversation,
    parse_datetime,
)


@pytest.fixture
def member(create_user: UserFactory) -> User:
    """会話を使うユーザー（login_id は yamada）。"""
    return create_user()


@pytest.fixture
def project(create_project: ProjectFactory, add_member: MemberFactory, member: User) -> Project:
    """チャットが有効で、member が参加しているプロジェクト。"""
    project = create_project()
    add_member(project, member)
    return project


@pytest.fixture
def logged_in(client: TestClient, member: User) -> TestClient:
    """member でログインした client。"""
    login_as(client, member.login_id)
    return client


def base_url(project: Project | int) -> str:
    project_id = project if isinstance(project, int) else project.id
    return f"/api/projects/{project_id}/conversations"


# ---- 共通の確認 ----


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "", None),
        ("POST", "", {}),
        ("GET", "/{cid}", None),
        ("PATCH", "/{cid}", {"title": "新しい名前"}),
        ("DELETE", "/{cid}", None),
        ("POST", "/{cid}/messages", {"content": "こんにちは", "model": "qwen2.5:0.5b"}),
    ],
)
class TestCommonChecks:
    """すべての会話の API で、共通の確認を同じ順で行う。"""

    def _call(
        self,
        client: TestClient,
        method: str,
        path: str,
        body: dict[str, str] | None,
        project_id: int,
        conversation_id: int,
    ) -> httpx2.Response:
        url = base_url(project_id) + path.format(cid=conversation_id)
        return client.request(method, url, json=body, headers=JSON_HEADERS)

    def test_not_logged_in(
        self,
        client: TestClient,
        db: Session,
        project: Project,
        member: User,
        method: str,
        path: str,
        body: dict[str, str] | None,
    ) -> None:
        """ログインしていなければ 401。"""
        conversation = make_conversation(db, project, member)

        response = self._call(client, method, path, body, project.id, conversation.id)

        assert response.status_code == 401

    def test_not_member(
        self,
        client: TestClient,
        db: Session,
        create_user: UserFactory,
        create_project: ProjectFactory,
        method: str,
        path: str,
        body: dict[str, str] | None,
    ) -> None:
        """参加していないプロジェクトは 404（管理者も同じ）。"""
        admin = create_user(login_id="admin", role="admin")
        project = create_project()
        conversation = make_conversation(db, project, admin)
        login_as(client, "admin")

        response = self._call(client, method, path, body, project.id, conversation.id)

        assert response.status_code == 404
        assert response.json() == PROJECT_NOT_FOUND

    def test_archived(
        self,
        logged_in: TestClient,
        db: Session,
        project: Project,
        member: User,
        method: str,
        path: str,
        body: dict[str, str] | None,
    ) -> None:
        """アーカイブされたプロジェクトは 404。"""
        conversation = make_conversation(db, project, member)
        project.is_archived = True
        db.commit()

        response = self._call(logged_in, method, path, body, project.id, conversation.id)

        assert response.status_code == 404
        assert response.json() == PROJECT_NOT_FOUND

    def test_chat_disabled(
        self,
        logged_in: TestClient,
        db: Session,
        project: Project,
        member: User,
        method: str,
        path: str,
        body: dict[str, str] | None,
    ) -> None:
        """チャットが無効なら 403（過去の会話も見られない）。"""
        conversation = make_conversation(db, project, member)
        project.chat_enabled = False
        db.commit()

        response = self._call(logged_in, method, path, body, project.id, conversation.id)

        assert response.status_code == 403
        assert response.json() == CHAT_DISABLED


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "", None),
        ("PATCH", "", {"title": "新しい名前"}),
        ("DELETE", "", None),
        ("POST", "/messages", {"content": "こんにちは", "model": "qwen2.5:0.5b"}),
    ],
)
class TestConversationChecks:
    """会話の ID があるパスで、自分の会話でない・削除した会話は 404。"""

    def _call(
        self, client: TestClient, method: str, path: str, body: object, url: str
    ) -> httpx2.Response:
        return client.request(method, url + path, json=body, headers=JSON_HEADERS)

    def test_other_users_conversation(
        self,
        logged_in: TestClient,
        db: Session,
        project: Project,
        create_user: UserFactory,
        add_member: MemberFactory,
        method: str,
        path: str,
        body: object,
    ) -> None:
        """同じプロジェクトの、ほかのユーザーの会話は 404。"""
        other = create_user(login_id="suzuki")
        add_member(project, other)
        conversation = make_conversation(db, project, other)

        response = self._call(
            logged_in, method, path, body, f"{base_url(project)}/{conversation.id}"
        )

        assert response.status_code == 404
        assert response.json() == CONVERSATION_NOT_FOUND

    def test_other_projects_conversation(
        self,
        logged_in: TestClient,
        db: Session,
        project: Project,
        member: User,
        create_project: ProjectFactory,
        add_member: MemberFactory,
        method: str,
        path: str,
        body: object,
    ) -> None:
        """自分の会話でも、ほかのプロジェクトの会話は 404。"""
        other_project = create_project(name="ほか")
        add_member(other_project, member)
        conversation = make_conversation(db, other_project, member)

        response = self._call(
            logged_in, method, path, body, f"{base_url(project)}/{conversation.id}"
        )

        assert response.status_code == 404
        assert response.json() == CONVERSATION_NOT_FOUND

    def test_deleted_conversation(
        self,
        logged_in: TestClient,
        db: Session,
        project: Project,
        member: User,
        method: str,
        path: str,
        body: object,
    ) -> None:
        """削除した会話は 404。"""
        conversation = make_conversation(db, project, member, deleted=True)

        response = self._call(
            logged_in, method, path, body, f"{base_url(project)}/{conversation.id}"
        )

        assert response.status_code == 404
        assert response.json() == CONVERSATION_NOT_FOUND

    def test_missing_conversation(
        self,
        logged_in: TestClient,
        project: Project,
        method: str,
        path: str,
        body: object,
    ) -> None:
        """ない会話は 404。"""
        response = self._call(logged_in, method, path, body, f"{base_url(project)}/999")

        assert response.status_code == 404
        assert response.json() == CONVERSATION_NOT_FOUND

    @pytest.mark.parametrize("conversation_id", ["0", str(2**63)])
    def test_conversation_id_out_of_range(
        self,
        logged_in: TestClient,
        project: Project,
        method: str,
        path: str,
        body: object,
        conversation_id: str,
    ) -> None:
        """会話の ID が 1〜bigint の最大値の外なら 422。"""
        response = self._call(
            logged_in, method, path, body, f"{base_url(project)}/{conversation_id}"
        )

        assert response.status_code == 422


# ---- 一覧 ----


def test_list_conversations(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """自分の会話だけを、updated_at の新しい順に返す（削除したもの・ほかの人のものを除く）。"""
    base = datetime(2026, 11, 14, 10, 0, tzinfo=UTC)
    older = make_conversation(db, project, member, title="古い", updated_at=base)
    newer = make_conversation(
        db, project, member, title=None, updated_at=base + timedelta(minutes=5)
    )
    make_conversation(db, project, member, title="削除", deleted=True)
    other = create_user(login_id="suzuki")
    add_member(project, other)
    make_conversation(db, project, other, title="ほかの人")
    other_project = create_project(name="ほか")
    add_member(other_project, member)
    make_conversation(db, other_project, member, title="ほかのプロジェクト")

    response = logged_in.get(base_url(project))

    assert response.status_code == 200
    body = response.json()
    assert [item["id"] for item in body] == [newer.id, older.id]
    assert body[0]["title"] is None
    assert body[1] == {
        "id": older.id,
        "title": "古い",
        "created_at": body[1]["created_at"],
        "updated_at": body[1]["updated_at"],
    }
    assert parse_datetime(body[1]["updated_at"]) == base


def test_list_conversations_empty(logged_in: TestClient, project: Project) -> None:
    """会話がなければ空の配列。"""
    response = logged_in.get(base_url(project))

    assert response.status_code == 200
    assert response.json() == []


# ---- 作成 ----


def test_create_conversation(
    logged_in: TestClient, db: Session, project: Project, member: User
) -> None:
    """会話を作ると 201。タイトルは null。"""
    response = logged_in.post(base_url(project), json={})

    assert response.status_code == 201
    body = response.json()
    assert body["title"] is None
    assert body["created_at"] == body["updated_at"]
    row = db.get(Conversation, body["id"])
    assert row is not None
    assert row.project_id == project.id
    assert row.user_id == member.id
    assert row.deleted_at is None


# ---- 詳細 ----


def test_get_conversation(
    logged_in: TestClient, db: Session, project: Project, member: User
) -> None:
    """会話の情報と、メッセージ（古い順）を返す。"""
    conversation = make_conversation(db, project, member, title="Docker")
    created_at = datetime(2026, 11, 14, 10, 0, tzinfo=UTC)
    rows = [
        Message(
            conversation_id=conversation.id,
            role="user",
            content="Docker とは",
            model="qwen2.5:0.5b",
            status="completed",
            created_at=created_at,
        ),
        Message(
            conversation_id=conversation.id,
            role="assistant",
            content="途中",
            model="qwen2.5:0.5b",
            status="interrupted",
            created_at=created_at,
        ),
    ]
    db.add_all(rows)
    db.commit()

    response = logged_in.get(f"{base_url(project)}/{conversation.id}")

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == conversation.id
    assert body["title"] == "Docker"
    assert [
        {k: v for k, v in message.items() if k != "created_at"} for message in body["messages"]
    ] == [
        {
            "id": rows[0].id,
            "role": "user",
            "content": "Docker とは",
            "model": "qwen2.5:0.5b",
            "status": "completed",
        },
        {
            "id": rows[1].id,
            "role": "assistant",
            "content": "途中",
            "model": "qwen2.5:0.5b",
            "status": "interrupted",
        },
    ]
    assert parse_datetime(body["messages"][0]["created_at"]) == created_at


# ---- タイトルの変更 ----


def test_update_title(logged_in: TestClient, db: Session, project: Project, member: User) -> None:
    """タイトルを変える。前後の空白は除かない。updated_at も変わる。"""
    old = datetime(2026, 11, 1, tzinfo=UTC)
    conversation = make_conversation(db, project, member, title="古い", updated_at=old)

    response = logged_in.patch(
        f"{base_url(project)}/{conversation.id}", json={"title": " 新しい名前 "}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["title"] == " 新しい名前 "
    assert parse_datetime(body["updated_at"]) > old
    db.refresh(conversation)
    assert conversation.title == " 新しい名前 "


@pytest.mark.parametrize("title", ["", "a" * 101, "a\x00b"], ids=["empty", "too-long", "nul"])
def test_update_title_invalid(
    logged_in: TestClient, db: Session, project: Project, member: User, title: str
) -> None:
    """タイトルは 1〜100 文字。NUL 文字は 422。"""
    conversation = make_conversation(db, project, member, title="古い")

    response = logged_in.patch(f"{base_url(project)}/{conversation.id}", json={"title": title})

    assert response.status_code == 422


def test_update_title_max_length(
    logged_in: TestClient, db: Session, project: Project, member: User
) -> None:
    """タイトルは 100 文字まで。"""
    conversation = make_conversation(db, project, member)

    response = logged_in.patch(f"{base_url(project)}/{conversation.id}", json={"title": "あ" * 100})

    assert response.status_code == 200
    assert response.json()["title"] == "あ" * 100


# ---- 削除 ----


def test_delete_conversation(
    logged_in: TestClient, db: Session, project: Project, member: User
) -> None:
    """削除すると 204。行は残り、deleted_at が入る。以降は 404 で、一覧にも出ない。"""
    conversation = make_conversation(db, project, member)

    response = logged_in.delete(f"{base_url(project)}/{conversation.id}", headers=JSON_HEADERS)

    assert response.status_code == 204
    db.expire_all()
    row = db.scalars(select(Conversation).where(Conversation.id == conversation.id)).one()
    assert row.deleted_at is not None
    assert logged_in.get(f"{base_url(project)}/{conversation.id}").status_code == 404
    assert logged_in.get(base_url(project)).json() == []


# ---- タイトルの自動の付け方 ----


@pytest.mark.parametrize(
    ("content", "title"),
    [
        ("Docker の使い方を教えて", "Docker の使い方を教えて"),
        ("  前後の空白\n\nと 改行\t タブ  ", "前後の空白 と 改行 タブ"),
        ("あ" * 30, "あ" * 30),
        ("あ" * 31, "あ" * 30 + "…"),
        ("  " + "い" * 29 + "\n\nう", "い" * 29 + " …"),
    ],
    ids=["short", "whitespace", "30-chars", "31-chars", "cut-after-space"],
)
def test_make_title(content: str, title: str) -> None:
    """空白をまとめ、前後の空白を除いて先頭 30 文字。超えたら「…」を付ける。"""
    assert make_title(content) == title
