"""ユーザーの管理の API（/api/admin/users...）のテスト。"""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import verify_password
from app.models import User, UserSession
from app.services import admin_users as users_service
from tests.conftest import (
    FORBIDDEN,
    JSON_HEADERS,
    TEST_PASSWORD,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    login_as,
    parse_datetime,
)

USER_NOT_FOUND = {"detail": "ユーザーが見つかりません"}
SELF_LOCKOUT = {"detail": "自分自身を無効にしたり、一般ユーザーにしたりすることはできません"}
LAST_ADMIN = {"detail": "有効な管理者がいなくなるため、変更できません"}

NEW_USER = {
    "login_id": "tanaka",
    "display_name": "田中",
    "password": "tanaka-pass",
    "role": "user",
}


def _session_count(db: Session, user_id: int) -> int:
    db.expire_all()
    return (
        db.scalar(
            select(func.count()).select_from(UserSession).where(UserSession.user_id == user_id)
        )
        or 0
    )


# ---- 権限 ----


ADMIN_USER_ENDPOINTS = [
    ("GET", "/api/admin/users", None),
    ("POST", "/api/admin/users", NEW_USER),
    ("GET", "/api/admin/users/1", None),
    ("PATCH", "/api/admin/users/1", {"display_name": "変更"}),
]


@pytest.mark.parametrize(("method", "path", "body"), ADMIN_USER_ENDPOINTS)
def test_general_user_forbidden(
    client: TestClient,
    create_user: UserFactory,
    method: str,
    path: str,
    body: dict[str, str] | None,
) -> None:
    """一般ユーザーは 403。"""
    create_user()
    login_as(client, "yamada")

    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 403
    assert response.json() == FORBIDDEN


@pytest.mark.parametrize(("method", "path", "body"), ADMIN_USER_ENDPOINTS)
def test_not_logged_in(
    client: TestClient, method: str, path: str, body: dict[str, str] | None
) -> None:
    """ログインしていなければ 401。"""
    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 401


# ---- 一覧 ----


def test_list_users(client: TestClient, admin: User, create_user: UserFactory) -> None:
    """無効なユーザーも含めて、ID の順に返す。"""
    inactive = create_user(login_id="suzuki", display_name="鈴木", is_active=False)
    user = create_user(login_id="yamada")

    response = client.get("/api/admin/users")

    assert response.status_code == 200
    body = response.json()
    assert [item["id"] for item in body] == [admin.id, inactive.id, user.id]
    assert body[1] == {
        "id": inactive.id,
        "login_id": "suzuki",
        "display_name": "鈴木",
        "role": "user",
        "is_active": False,
        "created_at": body[1]["created_at"],
        "updated_at": body[1]["updated_at"],
    }
    # 日時はタイムゾーン付き
    assert parse_datetime(body[1]["created_at"]).tzinfo is not None
    assert "password_hash" not in body[1]


# ---- 作成 ----


def test_create_user(client: TestClient, db: Session, admin: User) -> None:
    """201。作ったユーザーの情報を返し、そのユーザーでログインできる。"""
    response = client.post("/api/admin/users", json=NEW_USER)

    assert response.status_code == 201
    body = response.json()
    assert body["login_id"] == "tanaka"
    assert body["display_name"] == "田中"
    assert body["role"] == "user"
    assert body["is_active"] is True
    assert body["created_at"] == body["updated_at"]

    saved = db.get(User, body["id"])
    assert saved is not None
    assert saved.password_hash != "tanaka-pass"
    assert verify_password(saved.password_hash, "tanaka-pass")

    login_as(client, "tanaka", "tanaka-pass")


def test_create_admin_user(client: TestClient, admin: User) -> None:
    """ロールに admin を指定できる。"""
    response = client.post("/api/admin/users", json={**NEW_USER, "role": "admin"})

    assert response.status_code == 201
    assert response.json()["role"] == "admin"


@pytest.mark.parametrize("is_active", [True, False])
def test_create_user_duplicate_login_id(
    client: TestClient, admin: User, create_user: UserFactory, is_active: bool
) -> None:
    """ログイン ID がすでに使われていれば 409（無効なユーザーのものも含む）。"""
    create_user(login_id="tanaka", is_active=is_active)

    response = client.post("/api/admin/users", json=NEW_USER)

    assert response.status_code == 409
    assert response.json() == {"detail": "このログイン ID はすでに使われています"}


@pytest.mark.parametrize(
    "changes",
    [
        {"login_id": "ab"},  # 短すぎる
        {"login_id": "a" * 33},  # 長すぎる
        {"login_id": "Tanaka"},  # 大文字
        {"login_id": "田中"},  # 使えない文字
        {"display_name": ""},
        {"display_name": "あ" * 51},
        {"display_name": "田\x00中"},  # NUL 文字
        {"password": "a" * 7},
        {"password": "a" * 129},
        {"role": "owner"},
    ],
)
def test_create_user_invalid(client: TestClient, admin: User, changes: dict[str, str]) -> None:
    """入力の形式が正しくなければ 422。"""
    response = client.post("/api/admin/users", json={**NEW_USER, **changes})

    assert response.status_code == 422


def test_create_user_boundary(client: TestClient, admin: User) -> None:
    """文字数の上限・下限ちょうどは作れる。"""
    response = client.post(
        "/api/admin/users",
        json={
            "login_id": "a.b",
            "display_name": "あ" * 50,
            "password": "a" * 8,
            "role": "user",
        },
    )
    assert response.status_code == 201

    response = client.post(
        "/api/admin/users",
        json={
            "login_id": "a" * 32,
            "display_name": "あ",
            "password": "a" * 128,
            "role": "user",
        },
    )
    assert response.status_code == 201


@pytest.mark.parametrize("missing", ["login_id", "display_name", "password", "role"])
def test_create_user_missing_field(client: TestClient, admin: User, missing: str) -> None:
    """必須の項目がなければ 422。"""
    body = {key: value for key, value in NEW_USER.items() if key != missing}

    response = client.post("/api/admin/users", json=body)

    assert response.status_code == 422


# ---- 詳細 ----


def test_get_user_detail(
    client: TestClient,
    admin: User,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """ユーザーの情報と、参加しているプロジェクト（アーカイブしたものも含む。追加した順）。"""
    user = create_user()
    first = create_project(name="Z 最初に追加", is_archived=True)
    second = create_project(name="A 次に追加")
    create_project(name="不参加")
    base = datetime(2026, 11, 13, 1, 0, tzinfo=UTC)
    add_member(second, user, joined_at=base + timedelta(hours=1))
    add_member(first, user, joined_at=base)

    response = client.get(f"/api/admin/users/{user.id}")

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == user.id
    assert body["login_id"] == "yamada"
    assert body["display_name"] == "山田"
    assert body["role"] == "user"
    assert body["is_active"] is True
    assert set(body) == {
        "id",
        "login_id",
        "display_name",
        "role",
        "is_active",
        "created_at",
        "updated_at",
        "projects",
    }
    projects = body["projects"]
    assert [
        {key: value for key, value in item.items() if key != "joined_at"} for item in projects
    ] == [
        {"id": first.id, "name": "Z 最初に追加", "is_archived": True},
        {"id": second.id, "name": "A 次に追加", "is_archived": False},
    ]
    assert parse_datetime(projects[0]["joined_at"]) == base
    assert parse_datetime(projects[1]["joined_at"]) == base + timedelta(hours=1)


def test_get_user_detail_no_projects(client: TestClient, admin: User) -> None:
    """参加しているプロジェクトがなければ、projects は空。"""
    response = client.get(f"/api/admin/users/{admin.id}")

    assert response.status_code == 200
    assert response.json()["projects"] == []


def test_get_user_not_found(client: TestClient, admin: User) -> None:
    """存在しないユーザーは 404。"""
    response = client.get("/api/admin/users/999")

    assert response.status_code == 404
    assert response.json() == USER_NOT_FOUND


# ---- 変更 ----


def test_update_user_partial(
    client: TestClient, db: Session, admin: User, create_user: UserFactory
) -> None:
    """送った項目だけを変える。login_id は変えられない（送っても無視する）。"""
    user = create_user()
    before = client.get(f"/api/admin/users/{user.id}").json()

    response = client.patch(
        f"/api/admin/users/{user.id}",
        json={"display_name": "山田 太郎", "login_id": "changed"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["display_name"] == "山田 太郎"
    assert body["login_id"] == "yamada"
    assert body["role"] == "user"
    assert body["is_active"] is True
    assert body["created_at"] == before["created_at"]
    assert parse_datetime(body["updated_at"]) > parse_datetime(before["updated_at"])
    # パスワードは変わらず、セッションも消えない
    db.expire_all()
    saved = db.get(User, user.id)
    assert saved is not None
    assert verify_password(saved.password_hash, TEST_PASSWORD)


def test_update_user_role(client: TestClient, admin: User, create_user: UserFactory) -> None:
    """ほかのユーザーのロールを変えられる（管理者にする・一般に戻す）。"""
    user = create_user()

    response = client.patch(f"/api/admin/users/{user.id}", json={"role": "admin"})
    assert response.status_code == 200
    assert response.json()["role"] == "admin"

    response = client.patch(f"/api/admin/users/{user.id}", json={"role": "user"})
    assert response.status_code == 200
    assert response.json()["role"] == "user"


def test_update_other_admin_to_user(
    client: TestClient, admin: User, create_user: UserFactory
) -> None:
    """ほかの管理者を一般ユーザーにできる（自分が有効な管理者として残るため）。"""
    other = create_user(login_id="admin2", role="admin")

    response = client.patch(f"/api/admin/users/{other.id}", json={"role": "user"})

    assert response.status_code == 200
    assert response.json()["role"] == "user"


@pytest.mark.parametrize(
    "body",
    [
        {"display_name": None},
        {"role": None},
        {"is_active": None},
        {"password": None},
        {"display_name": ""},
        {"display_name": "あ" * 51},
        {"role": "owner"},
        {"password": "a" * 7},
        {"password": "a" * 129},
        {"is_active": "maybe"},
    ],
)
def test_update_user_invalid(
    client: TestClient, admin: User, create_user: UserFactory, body: dict[str, object]
) -> None:
    """入力の形式が正しくなければ 422（null も送れない）。"""
    user = create_user()

    response = client.patch(f"/api/admin/users/{user.id}", json=body)

    assert response.status_code == 422


def test_update_user_empty_body(client: TestClient, admin: User, create_user: UserFactory) -> None:
    """何も送らなければ、何も変えずに 200。"""
    user = create_user()
    before = client.get(f"/api/admin/users/{user.id}").json()

    response = client.patch(f"/api/admin/users/{user.id}", json={})

    assert response.status_code == 200
    before.pop("projects")
    assert response.json() == before


def test_update_user_not_found(client: TestClient, admin: User) -> None:
    """存在しないユーザーは 404。"""
    response = client.patch("/api/admin/users/999", json={"display_name": "変更"})

    assert response.status_code == 404
    assert response.json() == USER_NOT_FOUND


def test_update_self_deactivate(client: TestClient, admin: User) -> None:
    """自分自身を無効化しようとすると 400。"""
    response = client.patch(f"/api/admin/users/{admin.id}", json={"is_active": False})

    assert response.status_code == 400
    assert response.json() == SELF_LOCKOUT
    assert client.get("/api/auth/me").status_code == 200


def test_update_self_role_user(client: TestClient, admin: User) -> None:
    """自分のロールを user にしようとすると 400。"""
    response = client.patch(f"/api/admin/users/{admin.id}", json={"role": "user"})

    assert response.status_code == 400
    assert response.json() == SELF_LOCKOUT
    assert client.get("/api/auth/me").json()["user"]["role"] == "admin"


def test_update_self_allowed_fields(client: TestClient, admin: User) -> None:
    """自分自身でも、表示名の変更や、ロール admin・有効のままの指定はできる。"""
    response = client.patch(
        f"/api/admin/users/{admin.id}",
        json={"display_name": "新しい名前", "role": "admin", "is_active": True},
    )

    assert response.status_code == 200
    assert response.json()["display_name"] == "新しい名前"


def test_update_user_deactivate_deletes_sessions(
    client: TestClient, db: Session, admin: User, create_user: UserFactory
) -> None:
    """無効化すると、そのユーザーのセッションをすべて削除する（すぐにログアウトされる）。"""
    user = create_user()
    # 2つのブラウザでログインしている状態
    # （同じクライアントでログインし直すと、古いセッションは消えるため、クライアントを分ける）
    with TestClient(client.app) as user_client, TestClient(client.app) as other_client:
        login_as(user_client, "yamada")
        login_as(other_client, "yamada")
        assert _session_count(db, user.id) == 2

        response = client.patch(f"/api/admin/users/{user.id}", json={"is_active": False})

        assert response.status_code == 200
        assert response.json()["is_active"] is False
        assert _session_count(db, user.id) == 0
        assert user_client.get("/api/auth/me").status_code == 401
    # 操作した管理者のセッションは残る
    assert _session_count(db, admin.id) == 1

    # 有効に戻すと、またログインできる
    response = client.patch(f"/api/admin/users/{user.id}", json={"is_active": True})
    assert response.status_code == 200
    with TestClient(client.app) as user_client:
        login_as(user_client, "yamada")


def test_update_user_password_deletes_sessions(
    client: TestClient, db: Session, admin: User, create_user: UserFactory
) -> None:
    """パスワードを再設定すると、新しいパスワードでログインでき、セッションをすべて削除する。"""
    user = create_user()
    with TestClient(client.app) as user_client:
        login_as(user_client, "yamada")
        assert _session_count(db, user.id) == 1

        response = client.patch(f"/api/admin/users/{user.id}", json={"password": "new-password"})

        assert response.status_code == 200
        assert _session_count(db, user.id) == 0
        assert user_client.get("/api/auth/me").status_code == 401

        old = user_client.post(
            "/api/auth/login", json={"login_id": "yamada", "password": TEST_PASSWORD}
        )
        assert old.status_code == 401
        login_as(user_client, "yamada", "new-password")


def test_update_user_display_name_keeps_sessions(
    client: TestClient, db: Session, admin: User, create_user: UserFactory
) -> None:
    """表示名・ロールの変更では、セッションを削除しない。"""
    user = create_user()
    with TestClient(client.app) as user_client:
        login_as(user_client, "yamada")

        response = client.patch(
            f"/api/admin/users/{user.id}", json={"display_name": "変更", "role": "admin"}
        )

        assert response.status_code == 200
        assert _session_count(db, user.id) == 1
        assert user_client.get("/api/auth/me").json()["user"]["role"] == "admin"


def test_demoted_admin_loses_admin_api(
    client: TestClient, admin: User, create_user: UserFactory
) -> None:
    """一般ユーザーに変えられた管理者は、次のリクエストから管理者の API で 403 になる。"""
    other = create_user(login_id="admin2", role="admin")
    with TestClient(client.app) as other_client:
        login_as(other_client, "admin2")
        assert other_client.get("/api/admin/users").status_code == 200

        client.patch(f"/api/admin/users/{other.id}", json={"role": "user"})

        assert other_client.get("/api/admin/users").status_code == 403


# ---- 有効な管理者がいなくなる変更 ----
# API では、操作する管理者は自分を無効化・一般ユーザーにできないため、管理者が0人になる変更は
# 起きない（同時のリクエストへの備え）。サービスの関数を直接呼んで、規則を確かめる


@pytest.mark.parametrize("changes", [{"role": "user"}, {"is_active": False}])
def test_update_last_admin_rejected(
    db: Session, create_user: UserFactory, changes: dict[str, object]
) -> None:
    """有効な管理者が1人もいなくなる変更は LastAdminError（変更は保存しない）。"""
    only_admin = create_user(login_id="admin", role="admin")
    # 操作する人が管理者でなくなった直後などを想定し、一般ユーザーを操作者にする
    actor = create_user(login_id="yamada", role="user")

    with pytest.raises(users_service.LastAdminError):
        users_service.update_user(db, actor, only_admin, **changes)

    db.expire_all()
    saved = db.get(User, only_admin.id)
    assert saved is not None
    assert saved.role == "admin"
    assert saved.is_active is True


def test_update_last_admin_inactive_admins_not_counted(
    db: Session, create_user: UserFactory
) -> None:
    """無効な管理者は数えない。"""
    only_admin = create_user(login_id="admin", role="admin")
    create_user(login_id="admin2", role="admin", is_active=False)
    actor = create_user(login_id="yamada", role="user")

    with pytest.raises(users_service.LastAdminError):
        users_service.update_user(db, actor, only_admin, role="user")


def test_update_inactive_admin_when_only_one_active(
    client: TestClient, admin: User, create_user: UserFactory
) -> None:
    """有効な管理者が自分だけでも、ほかの（無効な）管理者は変えられる（自分が残るため）。"""
    inactive_admin = create_user(login_id="admin2", role="admin", is_active=False)

    response = client.patch(f"/api/admin/users/{inactive_admin.id}", json={"role": "user"})

    assert response.status_code == 200


def test_last_admin_error_message(
    client: TestClient, admin: User, create_user: UserFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """サービスが LastAdminError を出したら、API は 400 とメッセージを返す。"""
    user = create_user()

    def _raise(*_args: object, **_kwargs: object) -> None:
        raise users_service.LastAdminError

    monkeypatch.setattr(users_service, "_ensure_admin_remains", _raise)

    response = client.patch(f"/api/admin/users/{user.id}", json={"role": "user"})

    assert response.status_code == 400
    assert response.json() == LAST_ADMIN
