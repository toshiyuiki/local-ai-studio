"""プロジェクトの利用の API（GET /api/projects/{project_id}）と、me の projects のテスト。"""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from tests.conftest import (
    JSON_HEADERS,
    PROJECT_NOT_FOUND,
    TEST_PASSWORD,
    LlmModelAllower,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    allow_image_model,
    allow_lora,
    login_as,
)

# ---- GET /api/projects/{project_id} ----


def test_get_project_member(
    client: TestClient,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """メンバーは、プロジェクトの情報を取れる。"""
    user = create_user()
    project = create_project(name="企画", description="企画の説明", chat=True, rag=True)
    add_member(project, user)
    login_as(client, "yamada")

    response = client.get(f"/api/projects/{project.id}")

    assert response.status_code == 200
    assert response.json() == {
        "id": project.id,
        "name": "企画",
        "description": "企画の説明",
        "features": {
            "chat": True,
            "image": False,
            "rag": True,
            "image_search": False,
            "model3d": False,
            "sound": False,
            "voice": False,
        },
        "llm_models": [],
        "knowledge_bases": [],
        "image_models": [],
        "loras": [],
        "image_libraries": [],
    }


def test_get_project_llm_models(
    client: TestClient,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    allow_llm_model: LlmModelAllower,
) -> None:
    """llm_models は、許可している LLM の名前（名前の順）。ほかのプロジェクトの許可は入らない。"""
    user = create_user()
    project = create_project()
    other = create_project(name="ほか")
    add_member(project, user)
    allow_llm_model(project, "qwen2.5:0.5b")
    allow_llm_model(project, "gemma3:270m")
    allow_llm_model(other, "llama3:8b")
    login_as(client, "yamada")

    response = client.get(f"/api/projects/{project.id}")

    assert response.status_code == 200
    assert response.json()["llm_models"] == ["gemma3:270m", "qwen2.5:0.5b"]


def test_get_project_not_member(
    client: TestClient, create_user: UserFactory, create_project: ProjectFactory
) -> None:
    """参加していないプロジェクトは 404。"""
    create_user()
    project = create_project()
    login_as(client, "yamada")

    response = client.get(f"/api/projects/{project.id}")

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_get_project_admin_not_member(
    client: TestClient, create_user: UserFactory, create_project: ProjectFactory
) -> None:
    """管理者も、参加していなければ 404。"""
    create_user(login_id="admin", role="admin")
    project = create_project()
    login_as(client, "admin")

    response = client.get(f"/api/projects/{project.id}")

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_get_project_archived(
    client: TestClient,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """アーカイブしたプロジェクトは、メンバーでも 404。"""
    user = create_user()
    project = create_project(is_archived=True)
    add_member(project, user)
    login_as(client, "yamada")

    response = client.get(f"/api/projects/{project.id}")

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_get_project_unknown(client: TestClient, create_user: UserFactory) -> None:
    """存在しないプロジェクトは 404。"""
    create_user()
    login_as(client, "yamada")

    response = client.get("/api/projects/999")

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_get_project_not_logged_in(client: TestClient, create_project: ProjectFactory) -> None:
    """ログインしていなければ 401。"""
    project = create_project()

    response = client.get(f"/api/projects/{project.id}")

    assert response.status_code == 401


# ---- GET /api/auth/me の projects ----


def test_me_projects(
    client: TestClient,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """me の projects は、参加しているアーカイブされていないプロジェクトを、名前の順に返す。"""
    user = create_user()
    other = create_user(login_id="suzuki", display_name="鈴木")
    project_b = create_project(name="B プロジェクト", chat=True, image_search=True)
    project_a = create_project(name="A プロジェクト", chat=False, image=True)
    archived = create_project(name="C アーカイブ済み", is_archived=True)
    not_joined = create_project(name="D 不参加")
    add_member(project_b, user)
    add_member(project_a, user)
    add_member(archived, user)
    add_member(not_joined, other)
    login_as(client, "yamada")

    response = client.get("/api/auth/me")

    assert response.status_code == 200
    assert response.json()["projects"] == [
        {
            "id": project_a.id,
            "name": "A プロジェクト",
            "features": {
                "chat": False,
                "image": True,
                "rag": False,
                "image_search": False,
                "model3d": False,
                "sound": False,
                "voice": False,
            },
        },
        {
            "id": project_b.id,
            "name": "B プロジェクト",
            "features": {
                "chat": True,
                "image": False,
                "rag": False,
                "image_search": True,
                "model3d": False,
                "sound": False,
                "voice": False,
            },
        },
    ]


def test_me_projects_admin_only_joined(
    client: TestClient,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """管理者も、参加しているプロジェクトだけが入る。ログインのレスポンスも同じ。"""
    admin = create_user(login_id="admin", role="admin")
    joined = create_project(name="参加")
    create_project(name="不参加")
    add_member(joined, admin)

    response = client.post("/api/auth/login", json={"login_id": "admin", "password": TEST_PASSWORD})
    me = client.get("/api/auth/me").json()

    assert response.status_code == 200
    assert [project["name"] for project in response.json()["projects"]] == ["参加"]
    assert me == response.json()


def test_archive_hides_project(
    client: TestClient,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """管理者がアーカイブすると、メンバーの me と GET /api/projects/{id} から消え、解除で戻る。"""
    create_user(login_id="admin", role="admin")
    user = create_user()
    project = create_project()
    add_member(project, user)

    # 管理者がアーカイブする
    login_as(client, "admin")
    response = client.patch(f"/api/admin/projects/{project.id}", json={"is_archived": True})
    assert response.status_code == 200

    login_as(client, "yamada")
    assert client.get("/api/auth/me").json()["projects"] == []
    assert client.get(f"/api/projects/{project.id}").status_code == 404

    # アーカイブを解除すると、元に戻る
    login_as(client, "admin")
    response = client.patch(f"/api/admin/projects/{project.id}", json={"is_archived": False})
    assert response.status_code == 200

    login_as(client, "yamada")
    assert [p["id"] for p in client.get("/api/auth/me").json()["projects"]] == [project.id]
    assert client.get(f"/api/projects/{project.id}").status_code == 200


def test_removed_member_loses_access(
    client: TestClient,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """メンバーから外すと、me と GET /api/projects/{id} から消える。"""
    create_user(login_id="admin", role="admin")
    user = create_user()
    project = create_project()
    add_member(project, user)

    login_as(client, "admin")
    response = client.delete(
        f"/api/admin/projects/{project.id}/members/{user.id}", headers=JSON_HEADERS
    )
    assert response.status_code == 204

    login_as(client, "yamada")
    assert client.get("/api/auth/me").json()["projects"] == []
    assert client.get(f"/api/projects/{project.id}").status_code == 404


def test_get_project_llm_models_chat_disabled(
    client: TestClient,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    allow_llm_model: LlmModelAllower,
) -> None:
    """チャットが無効なプロジェクトでも、llm_models を返す。"""
    user = create_user()
    project = create_project(chat=False)
    add_member(project, user)
    allow_llm_model(project, "qwen2.5:0.5b")
    login_as(client, "yamada")

    response = client.get(f"/api/projects/{project.id}")

    assert response.status_code == 200
    assert response.json()["llm_models"] == ["qwen2.5:0.5b"]


def test_get_project_image_models_loras(
    client: TestClient,
    db: Session,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """image_models・loras は、許可している名前（名前の順）。画像生成が無効でも返す。

    ほかのプロジェクトの許可は入らない。
    """
    user = create_user()
    project = create_project(image=False)
    other = create_project(name="ほか")
    add_member(project, user)
    allow_image_model(db, project, "v1-5.safetensors")
    allow_image_model(db, project, "a.safetensors")
    allow_lora(db, project, "lcm.safetensors")
    allow_image_model(db, other, "other.safetensors")
    allow_lora(db, other, "other-lora.safetensors")
    login_as(client, "yamada")

    response = client.get(f"/api/projects/{project.id}")

    assert response.status_code == 200
    assert response.json()["image_models"] == ["a.safetensors", "v1-5.safetensors"]
    assert response.json()["loras"] == ["lcm.safetensors"]
