"""プロジェクトとメンバーの管理の API（/api/admin/projects...）のテスト。"""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Project, ProjectMember, User
from app.models.project import FEATURES, feature_column
from app.schemas.admin import ProjectFeaturesCreate, ProjectFeaturesUpdate
from app.schemas.project import ProjectFeatures
from tests.conftest import (
    FORBIDDEN,
    JSON_HEADERS,
    PROJECT_NOT_FOUND,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    login_as,
    parse_datetime,
)

NAME_TAKEN = {"detail": "このプロジェクト名はすでに使われています"}

ALL_DISABLED = {
    "chat": False,
    "image": False,
    "rag": False,
    "image_search": False,
    "model3d": False,
    "sound": False,
    "voice": False,
}


# ---- 権限 ----


ADMIN_PROJECT_ENDPOINTS = [
    ("GET", "/api/admin/projects", None),
    ("POST", "/api/admin/projects", {"name": "新規"}),
    ("GET", "/api/admin/projects/1", None),
    ("PATCH", "/api/admin/projects/1", {"name": "変更"}),
    ("GET", "/api/admin/projects/1/members", None),
    ("POST", "/api/admin/projects/1/members", {"user_id": 1}),
    ("DELETE", "/api/admin/projects/1/members/1", None),
]


@pytest.mark.parametrize("schema", [ProjectFeatures, ProjectFeaturesCreate, ProjectFeaturesUpdate])
def test_feature_schemas_match_features(schema: type) -> None:
    """features の型の項目と、Project の列が、機能の一覧（FEATURES）とそろっている。"""
    assert tuple(schema.model_fields) == FEATURES
    for feature in FEATURES:
        assert hasattr(Project, feature_column(feature))


@pytest.mark.parametrize(("method", "path", "body"), ADMIN_PROJECT_ENDPOINTS)
def test_general_user_forbidden(
    client: TestClient,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    method: str,
    path: str,
    body: dict[str, object] | None,
) -> None:
    """一般ユーザーは、参加しているプロジェクトでも 403。"""
    user = create_user()
    project = create_project()
    add_member(project, user)
    login_as(client, "yamada")

    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 403
    assert response.json() == FORBIDDEN


@pytest.mark.parametrize(("method", "path", "body"), ADMIN_PROJECT_ENDPOINTS)
def test_not_logged_in(
    client: TestClient, method: str, path: str, body: dict[str, object] | None
) -> None:
    """ログインしていなければ 401。"""
    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 401


# ---- 一覧・詳細 ----


def test_list_projects(
    client: TestClient,
    admin: User,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """アーカイブしたものも含めて ID の順に返す。member_count は無効なユーザーも数える。"""
    first = create_project(name="B", description="説明 B", chat=True, image=True)
    second = create_project(name="A", is_archived=True)
    add_member(first, create_user(login_id="yamada"))
    add_member(first, create_user(login_id="suzuki", is_active=False))

    response = client.get("/api/admin/projects")

    assert response.status_code == 200
    body = response.json()
    assert [item["id"] for item in body] == [first.id, second.id]
    assert body[0] == {
        "id": first.id,
        "name": "B",
        "description": "説明 B",
        "features": {
            "chat": True,
            "image": True,
            "rag": False,
            "image_search": False,
            "model3d": False,
            "sound": False,
            "voice": False,
        },
        "is_archived": False,
        "member_count": 2,
        "created_at": body[0]["created_at"],
        "updated_at": body[0]["updated_at"],
    }
    assert body[1]["is_archived"] is True
    assert body[1]["member_count"] == 0
    assert parse_datetime(body[0]["created_at"]).tzinfo is not None


def test_list_projects_empty(client: TestClient, admin: User) -> None:
    """プロジェクトがなければ空の配列。"""
    response = client.get("/api/admin/projects")

    assert response.status_code == 200
    assert response.json() == []


def test_get_project(
    client: TestClient,
    admin: User,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """管理者は、参加していない・アーカイブしたプロジェクトの情報も取れる。"""
    project = create_project(name="アーカイブ済み", is_archived=True, rag=True)
    add_member(project, admin)

    response = client.get(f"/api/admin/projects/{project.id}")

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == project.id
    assert body["name"] == "アーカイブ済み"
    assert body["is_archived"] is True
    assert body["features"] == {**ALL_DISABLED, "chat": True, "rag": True}
    assert body["member_count"] == 1


def test_get_project_not_found(client: TestClient, admin: User) -> None:
    """存在しないプロジェクトは 404。"""
    response = client.get("/api/admin/projects/999")

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


# ---- 作成 ----


def test_create_project(client: TestClient, db: Session, admin: User) -> None:
    """201。作ったプロジェクトの情報を返す。"""
    response = client.post(
        "/api/admin/projects",
        json={
            "name": "サンプルプロジェクト",
            "description": "説明",
            "features": {"chat": True, "image": False, "rag": True},
        },
    )

    assert response.status_code == 201
    body = response.json()
    assert body["name"] == "サンプルプロジェクト"
    assert body["description"] == "説明"
    assert body["features"] == {**ALL_DISABLED, "chat": True, "rag": True}
    assert body["is_archived"] is False
    assert body["member_count"] == 0
    assert body["created_at"] == body["updated_at"]
    saved = db.get(Project, body["id"])
    assert saved is not None
    assert saved.rag_enabled is True
    # 作成した管理者も、自動ではメンバーにならない
    assert client.get("/api/auth/me").json()["projects"] == []


def test_create_project_defaults(client: TestClient, admin: User) -> None:
    """説明を省略したら空、機能を省略したらすべて無効。"""
    response = client.post("/api/admin/projects", json={"name": "最小"})

    assert response.status_code == 201
    body = response.json()
    assert body["description"] == ""
    assert body["features"] == ALL_DISABLED


@pytest.mark.parametrize("is_archived", [False, True])
def test_create_project_duplicate_name(
    client: TestClient, admin: User, create_project: ProjectFactory, is_archived: bool
) -> None:
    """名称がすでに使われていれば 409（アーカイブしたものも含む）。"""
    create_project(name="重複", is_archived=is_archived)

    response = client.post("/api/admin/projects", json={"name": "重複"})

    assert response.status_code == 409
    assert response.json() == NAME_TAKEN


@pytest.mark.parametrize(
    "body",
    [
        {"name": ""},
        {"name": "あ" * 101},
        {"name": "a\x00b"},
        {"name": "正常", "description": "あ" * 1001},
        {"name": "正常", "description": "a\x00b"},
        {"name": "正常", "features": {"chat": True}},  # 作成では3つの機能が必須
        {"name": "正常", "features": None},
        {
            "name": "正常",
            "features": {"chat": True, "image": True, "rag": True, "image_search": None},
        },
        {"name": None},
        {"description": "名称がない"},
    ],
)
def test_create_project_invalid(client: TestClient, admin: User, body: dict[str, object]) -> None:
    """入力の形式が正しくなければ 422。"""
    response = client.post("/api/admin/projects", json=body)

    assert response.status_code == 422


def test_create_project_image_search(client: TestClient, db: Session, admin: User) -> None:
    """features の image_search を受け付ける。省略したら無効（25_api_image_search.md の「5.」）。"""
    response = client.post(
        "/api/admin/projects",
        json={
            "name": "画像検索",
            "features": {"chat": False, "image": False, "rag": False, "image_search": True},
        },
    )
    omitted = client.post(
        "/api/admin/projects",
        json={"name": "省略", "features": {"chat": True, "image": False, "rag": False}},
    )

    assert response.status_code == 201
    assert response.json()["features"]["image_search"] is True
    saved = db.get(Project, response.json()["id"])
    assert saved is not None
    assert saved.image_search_enabled is True
    assert omitted.status_code == 201
    assert omitted.json()["features"] == {**ALL_DISABLED, "chat": True}


def test_create_project_model3d(client: TestClient, db: Session, admin: User) -> None:
    """features の model3d を受け付ける。省略したら無効（26_api_model3d.md の「3.」）。"""
    response = client.post(
        "/api/admin/projects",
        json={
            "name": "3D モデル",
            "features": {"chat": False, "image": False, "rag": False, "model3d": True},
        },
    )

    assert response.status_code == 201
    assert response.json()["features"] == {**ALL_DISABLED, "model3d": True}
    saved = db.get(Project, response.json()["id"])
    assert saved is not None
    assert saved.model3d_enabled is True


def test_update_project_model3d_only(
    client: TestClient, admin: User, create_project: ProjectFactory
) -> None:
    """features の model3d だけを送ると、model3d だけを変える。null は 422。"""
    project = create_project(chat=True, image_search=True)
    url = f"/api/admin/projects/{project.id}"

    response = client.patch(url, json={"features": {"model3d": True}})

    assert response.status_code == 200
    assert response.json()["features"] == {
        **ALL_DISABLED,
        "chat": True,
        "image_search": True,
        "model3d": True,
    }
    assert client.patch(url, json={"features": {"model3d": None}}).status_code == 422


def test_create_and_update_project_sound(client: TestClient, db: Session, admin: User) -> None:
    """features の sound を受け付ける。作成で省略したら無効、変更で送れば sound だけを変える
    （27_api_sound.md の「3.」）。null は 422。"""
    created = client.post(
        "/api/admin/projects",
        json={"name": "効果音", "features": {"chat": True, "image": False, "rag": False}},
    )
    assert created.status_code == 201
    assert created.json()["features"] == {**ALL_DISABLED, "chat": True}
    url = f"/api/admin/projects/{created.json()['id']}"

    response = client.patch(url, json={"features": {"sound": True}})

    assert response.status_code == 200
    assert response.json()["features"] == {**ALL_DISABLED, "chat": True, "sound": True}
    saved = db.get(Project, created.json()["id"])
    assert saved is not None
    assert saved.sound_enabled is True
    assert client.patch(url, json={"features": {"sound": None}}).status_code == 422


def test_create_and_update_project_voice(client: TestClient, db: Session, admin: User) -> None:
    """features の voice を受け付ける。作成で省略したら無効、変更で送れば voice だけを変える
    （28_api_voice.md の「4.」）。null は 422。"""
    created = client.post(
        "/api/admin/projects",
        json={"name": "ボイス", "features": {"chat": True, "image": False, "rag": False}},
    )
    assert created.status_code == 201
    assert created.json()["features"] == {**ALL_DISABLED, "chat": True}
    url = f"/api/admin/projects/{created.json()['id']}"

    response = client.patch(url, json={"features": {"voice": True}})

    assert response.status_code == 200
    assert response.json()["features"] == {**ALL_DISABLED, "chat": True, "voice": True}
    saved = db.get(Project, created.json()["id"])
    assert saved is not None
    assert saved.voice_enabled is True
    assert client.patch(url, json={"features": {"voice": None}}).status_code == 422


def test_update_project_image_search_only(
    client: TestClient, admin: User, create_project: ProjectFactory
) -> None:
    """features の image_search だけを送ると、image_search だけを変える。"""
    project = create_project(chat=True, rag=True)

    response = client.patch(
        f"/api/admin/projects/{project.id}", json={"features": {"image_search": True}}
    )

    assert response.status_code == 200
    assert response.json()["features"] == {
        **ALL_DISABLED,
        "chat": True,
        "rag": True,
        "image_search": True,
    }


def test_create_project_boundary(client: TestClient, admin: User) -> None:
    """文字数の上限ちょうどは作れる。"""
    response = client.post(
        "/api/admin/projects", json={"name": "あ" * 100, "description": "い" * 1000}
    )

    assert response.status_code == 201


# ---- 変更 ----


def test_update_project_partial(
    client: TestClient, admin: User, create_project: ProjectFactory
) -> None:
    """送った項目だけを変える。features も、送った機能だけを変える。"""
    project = create_project(name="元の名前", description="元の説明", chat=True, image=False)
    before = client.get(f"/api/admin/projects/{project.id}").json()

    response = client.patch(f"/api/admin/projects/{project.id}", json={"features": {"image": True}})

    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "元の名前"
    assert body["description"] == "元の説明"
    assert body["features"] == {**ALL_DISABLED, "chat": True, "image": True}
    assert body["is_archived"] is False
    assert body["created_at"] == before["created_at"]
    assert parse_datetime(body["updated_at"]) > parse_datetime(before["updated_at"])


def test_update_project_all_fields(
    client: TestClient,
    admin: User,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """名称・説明・機能・アーカイブをまとめて変えられる。member_count も返す。"""
    project = create_project()
    add_member(project, create_user())

    response = client.patch(
        f"/api/admin/projects/{project.id}",
        json={
            "name": "新しい名前",
            "description": "",
            "features": {
                "chat": False,
                "image": True,
                "rag": True,
                "image_search": True,
                "model3d": True,
                "sound": True,
                "voice": True,
            },
            "is_archived": True,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "新しい名前"
    assert body["description"] == ""
    assert body["features"] == {
        "chat": False,
        "image": True,
        "rag": True,
        "image_search": True,
        "model3d": True,
        "sound": True,
        "voice": True,
    }
    assert body["is_archived"] is True
    assert body["member_count"] == 1


def test_update_project_same_name(
    client: TestClient, admin: User, create_project: ProjectFactory
) -> None:
    """自分自身と同じ名称を送っても 409 にならない。"""
    project = create_project(name="同じ")

    response = client.patch(f"/api/admin/projects/{project.id}", json={"name": "同じ"})

    assert response.status_code == 200


@pytest.mark.parametrize("is_archived", [False, True])
def test_update_project_duplicate_name(
    client: TestClient, admin: User, create_project: ProjectFactory, is_archived: bool
) -> None:
    """ほかのプロジェクト（アーカイブしたものも含む）の名称にすると 409。"""
    create_project(name="使用中", is_archived=is_archived)
    project = create_project(name="変更する")

    response = client.patch(f"/api/admin/projects/{project.id}", json={"name": "使用中"})

    assert response.status_code == 409
    assert response.json() == NAME_TAKEN


@pytest.mark.parametrize(
    "body",
    [
        {"name": None},
        {"name": ""},
        {"name": "あ" * 101},
        {"description": None},
        {"description": "あ" * 1001},
        {"features": None},
        {"features": {"chat": None}},
        {"features": {"image_search": None}},
        {"is_archived": None},
    ],
)
def test_update_project_invalid(
    client: TestClient, admin: User, create_project: ProjectFactory, body: dict[str, object]
) -> None:
    """入力の形式が正しくなければ 422（null も送れない）。"""
    project = create_project()

    response = client.patch(f"/api/admin/projects/{project.id}", json=body)

    assert response.status_code == 422


def test_update_project_not_found(client: TestClient, admin: User) -> None:
    """存在しないプロジェクトは 404。"""
    response = client.patch("/api/admin/projects/999", json={"name": "変更"})

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


# ---- メンバー ----


def test_list_members(
    client: TestClient,
    admin: User,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """無効なユーザーも含めて、追加した順に返す。"""
    project = create_project()
    other_project = create_project(name="別")
    first = create_user(login_id="suzuki", display_name="鈴木", is_active=False)
    second = create_user(login_id="yamada", display_name="山田", role="admin")
    base = datetime(2026, 11, 13, 1, 0, tzinfo=UTC)
    add_member(project, second, joined_at=base + timedelta(minutes=5))
    add_member(project, first, joined_at=base)
    add_member(other_project, admin)

    response = client.get(f"/api/admin/projects/{project.id}/members")

    assert response.status_code == 200
    body = response.json()
    assert [{key: value for key, value in item.items() if key != "joined_at"} for item in body] == [
        {
            "user_id": first.id,
            "login_id": "suzuki",
            "display_name": "鈴木",
            "role": "user",
            "is_active": False,
        },
        {
            "user_id": second.id,
            "login_id": "yamada",
            "display_name": "山田",
            "role": "admin",
            "is_active": True,
        },
    ]
    assert parse_datetime(body[0]["joined_at"]) == base


def test_list_members_project_not_found(client: TestClient, admin: User) -> None:
    """存在しないプロジェクトは 404。"""
    response = client.get("/api/admin/projects/999/members")

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_add_member(
    client: TestClient,
    db: Session,
    admin: User,
    create_user: UserFactory,
    create_project: ProjectFactory,
) -> None:
    """201。追加したメンバーの情報を返し、そのユーザーがプロジェクトを使えるようになる。"""
    user = create_user()
    project = create_project()

    response = client.post(f"/api/admin/projects/{project.id}/members", json={"user_id": user.id})

    assert response.status_code == 201
    body = response.json()
    assert body["user_id"] == user.id
    assert body["login_id"] == "yamada"
    assert body["display_name"] == "山田"
    assert body["role"] == "user"
    assert body["is_active"] is True
    assert parse_datetime(body["joined_at"]).tzinfo is not None
    assert db.get(ProjectMember, (project.id, user.id)) is not None

    with TestClient(client.app) as user_client:
        login_as(user_client, "yamada")
        assert user_client.get(f"/api/projects/{project.id}").status_code == 200


def test_add_inactive_member(
    client: TestClient, admin: User, create_user: UserFactory, create_project: ProjectFactory
) -> None:
    """無効なユーザーも追加できる。"""
    user = create_user(is_active=False)
    project = create_project()

    response = client.post(f"/api/admin/projects/{project.id}/members", json={"user_id": user.id})

    assert response.status_code == 201
    assert response.json()["is_active"] is False


def test_add_member_to_archived_project(
    client: TestClient, admin: User, create_user: UserFactory, create_project: ProjectFactory
) -> None:
    """アーカイブしたプロジェクトにも追加できる（解除したときに使えるように）。"""
    user = create_user()
    project = create_project(is_archived=True)

    response = client.post(f"/api/admin/projects/{project.id}/members", json={"user_id": user.id})

    assert response.status_code == 201


def test_add_member_already(
    client: TestClient,
    admin: User,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """すでにメンバーなら 409。"""
    user = create_user()
    project = create_project()
    add_member(project, user)

    response = client.post(f"/api/admin/projects/{project.id}/members", json={"user_id": user.id})

    assert response.status_code == 409
    assert response.json() == {"detail": "このユーザーはすでにメンバーです"}


def test_add_member_user_not_found(
    client: TestClient, admin: User, create_project: ProjectFactory
) -> None:
    """ユーザーがいなければ 404。"""
    project = create_project()

    response = client.post(f"/api/admin/projects/{project.id}/members", json={"user_id": 999})

    assert response.status_code == 404
    assert response.json() == {"detail": "ユーザーが見つかりません"}


def test_add_member_project_not_found(client: TestClient, admin: User) -> None:
    """プロジェクトがなければ 404。"""
    response = client.post("/api/admin/projects/999/members", json={"user_id": admin.id})

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


@pytest.mark.parametrize("body", [{}, {"user_id": None}, {"user_id": "abc"}])
def test_add_member_invalid(
    client: TestClient, admin: User, create_project: ProjectFactory, body: dict[str, object]
) -> None:
    """user_id がない・形式が違えば 422。"""
    project = create_project()

    response = client.post(f"/api/admin/projects/{project.id}/members", json=body)

    assert response.status_code == 422


def test_add_self_as_member(
    client: TestClient, admin: User, create_project: ProjectFactory
) -> None:
    """管理者が自分を追加すると、me の projects に入り、プロジェクトを使える。"""
    project = create_project()

    response = client.post(f"/api/admin/projects/{project.id}/members", json={"user_id": admin.id})

    assert response.status_code == 201
    assert [p["id"] for p in client.get("/api/auth/me").json()["projects"]] == [project.id]
    assert client.get(f"/api/projects/{project.id}").status_code == 200


def test_remove_member(
    client: TestClient,
    db: Session,
    admin: User,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """204。行を削除する。ユーザーは残り、もう一度追加できる。"""
    user = create_user()
    project = create_project()
    add_member(project, user)

    response = client.delete(
        f"/api/admin/projects/{project.id}/members/{user.id}", headers=JSON_HEADERS
    )

    assert response.status_code == 204
    assert response.content == b""
    db.expire_all()
    assert db.get(ProjectMember, (project.id, user.id)) is None
    assert db.get(User, user.id) is not None
    assert client.get(f"/api/admin/projects/{project.id}").json()["member_count"] == 0

    response = client.post(f"/api/admin/projects/{project.id}/members", json={"user_id": user.id})
    assert response.status_code == 201


def test_remove_member_not_member(
    client: TestClient, admin: User, create_user: UserFactory, create_project: ProjectFactory
) -> None:
    """メンバーでないユーザー・存在しないユーザーは 404。"""
    user = create_user()
    project = create_project()

    for user_id in (user.id, 999):
        response = client.delete(
            f"/api/admin/projects/{project.id}/members/{user_id}", headers=JSON_HEADERS
        )
        assert response.status_code == 404
        assert response.json() == {"detail": "メンバーが見つかりません"}


def test_remove_member_project_not_found(client: TestClient, admin: User) -> None:
    """プロジェクトがなければ 404。"""
    response = client.delete(f"/api/admin/projects/999/members/{admin.id}", headers=JSON_HEADERS)

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_remove_member_requires_json_content_type(
    client: TestClient,
    admin: User,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """本文のない DELETE も、Content-Type が application/json でなければ 415（CSRF 対策）。"""
    user = create_user()
    project = create_project()
    add_member(project, user)

    response = client.delete(f"/api/admin/projects/{project.id}/members/{user.id}")

    assert response.status_code == 415


# ---- ID の範囲 ----

# DB の ID（bigint）の範囲を超える値
OUT_OF_RANGE_ID = 2**63


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", f"/api/projects/{OUT_OF_RANGE_ID}", None),
        ("GET", f"/api/admin/users/{OUT_OF_RANGE_ID}", None),
        ("PATCH", f"/api/admin/users/{OUT_OF_RANGE_ID}", {"display_name": "変更"}),
        ("GET", f"/api/admin/projects/{OUT_OF_RANGE_ID}", None),
        ("PATCH", f"/api/admin/projects/{OUT_OF_RANGE_ID}", {"name": "変更"}),
        ("GET", f"/api/admin/projects/{OUT_OF_RANGE_ID}/members", None),
        ("POST", "/api/admin/projects/1/members", {"user_id": OUT_OF_RANGE_ID}),
        ("DELETE", f"/api/admin/projects/1/members/{OUT_OF_RANGE_ID}", None),
        ("GET", "/api/admin/users/0", None),
        ("POST", "/api/admin/projects/1/members", {"user_id": 0}),
    ],
)
def test_id_out_of_range(
    client: TestClient,
    admin: User,
    create_project: ProjectFactory,
    method: str,
    path: str,
    body: dict[str, object] | None,
) -> None:
    """ID が DB の範囲（1〜bigint の最大値）の外なら、DB のエラー（500）ではなく 422。"""
    create_project()

    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 422
