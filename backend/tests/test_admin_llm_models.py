"""LLM の管理の API（/api/admin/llm-models、/api/admin/projects/{id}/llm-models）のテスト。"""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Project, ProjectLlmModel, User
from app.services import llm_models as llm_models_service
from app.services.audit import AuditActor
from tests.conftest import (
    FORBIDDEN,
    JSON_HEADERS,
    OLLAMA_UNAVAILABLE,
    PROJECT_NOT_FOUND,
    LlmModelAllower,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    login_as,
    parse_datetime,
)
from tests.fake_ollama import FakeOllamaClient, ollama_model

# ---- 権限 ----


LLM_ENDPOINTS = [
    ("GET", "/api/admin/llm-models", None),
    ("GET", "/api/admin/projects/1/llm-models", None),
    ("PUT", "/api/admin/projects/1/llm-models", {"names": []}),
]


@pytest.mark.parametrize(("method", "path", "body"), LLM_ENDPOINTS)
def test_general_user_forbidden(
    client: TestClient,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    fake_ollama: FakeOllamaClient,
    method: str,
    path: str,
    body: dict[str, object] | None,
) -> None:
    """一般ユーザーは、参加しているプロジェクトでも 403。"""
    user = create_user()
    add_member(create_project(), user)
    login_as(client, "yamada")

    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 403
    assert response.json() == FORBIDDEN


@pytest.mark.parametrize(("method", "path", "body"), LLM_ENDPOINTS)
def test_not_logged_in(
    client: TestClient, method: str, path: str, body: dict[str, object] | None
) -> None:
    """ログインしていなければ 401。"""
    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 401


# ---- GET /api/admin/llm-models ----


def test_list_llm_models(
    client: TestClient,
    admin: User,
    create_project: ProjectFactory,
    allow_llm_model: LlmModelAllower,
    fake_ollama: FakeOllamaClient,
) -> None:
    """Ollama の LLM を名前の順に返し、許可しているプロジェクトの数（アーカイブも含む）を付ける。"""
    fake_ollama.models = [ollama_model("qwen2.5:0.5b"), ollama_model("gemma3:270m", None)]
    first = create_project(name="A")
    archived = create_project(name="B", is_archived=True)
    allow_llm_model(first, "qwen2.5:0.5b")
    allow_llm_model(archived, "qwen2.5:0.5b")
    # Ollama にないモデルの許可は、一覧に出ない
    allow_llm_model(first, "removed:1b")

    response = client.get("/api/admin/llm-models")

    assert response.status_code == 200
    body = response.json()
    assert [model["name"] for model in body] == ["gemma3:270m", "qwen2.5:0.5b"]
    assert body[0]["parameter_size"] is None
    assert body[0]["project_count"] == 0
    assert body[1] == {
        "name": "qwen2.5:0.5b",
        "parameter_size": "494.03M",
        "size": 397821319,
        "modified_at": "2026-11-12T14:24:15Z",
        "project_count": 2,
    }


def test_list_llm_models_ollama_unavailable(
    client: TestClient, admin: User, fake_ollama: FakeOllamaClient
) -> None:
    """Ollama に接続できなければ 503。"""
    fake_ollama.unavailable = True

    response = client.get("/api/admin/llm-models")

    assert response.status_code == 503
    assert response.json() == OLLAMA_UNAVAILABLE


# ---- GET /api/admin/projects/{id}/llm-models ----


def test_list_project_llm_models(
    client: TestClient,
    admin: User,
    create_project: ProjectFactory,
    allow_llm_model: LlmModelAllower,
    fake_ollama: FakeOllamaClient,
) -> None:
    """許可している LLM を名前の順に返す。Ollama は呼ばない。

    アーカイブしたプロジェクトでも使える。
    """
    project = create_project(is_archived=True)
    allow_llm_model(project, "qwen2.5:0.5b")
    allow_llm_model(project, "gemma3:270m")
    allow_llm_model(create_project(name="ほか"), "llama3:8b")

    response = client.get(f"/api/admin/projects/{project.id}/llm-models")

    assert response.status_code == 200
    body = response.json()
    assert [model["name"] for model in body] == ["gemma3:270m", "qwen2.5:0.5b"]
    parse_datetime(body[0]["created_at"])
    assert fake_ollama.list_models_calls == 0


def test_list_project_llm_models_not_found(client: TestClient, admin: User) -> None:
    """プロジェクトがなければ 404。"""
    response = client.get("/api/admin/projects/999/llm-models")

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


# ---- PUT /api/admin/projects/{id}/llm-models ----


def _allowed_names(db: Session, project: Project) -> list[str]:
    db.expire_all()
    return list(
        db.scalars(
            select(ProjectLlmModel.model_name)
            .where(ProjectLlmModel.project_id == project.id)
            .order_by(ProjectLlmModel.model_name)
        )
    )


def test_update_project_llm_models(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    allow_llm_model: LlmModelAllower,
    fake_ollama: FakeOllamaClient,
) -> None:
    """送った一覧で置き換える。残した許可の日時は変わらない。updated_at は変えない。"""
    fake_ollama.models = [ollama_model("qwen2.5:0.5b"), ollama_model("gemma3:270m")]
    project = create_project()
    updated_at = project.updated_at
    kept = allow_llm_model(project, "qwen2.5:0.5b")
    allow_llm_model(project, "removed:1b")

    response = client.put(
        f"/api/admin/projects/{project.id}/llm-models",
        json={"names": ["qwen2.5:0.5b", "gemma3:270m", "gemma3:270m"]},
    )

    assert response.status_code == 200
    body = response.json()
    assert [model["name"] for model in body] == ["gemma3:270m", "qwen2.5:0.5b"]
    assert parse_datetime(body[1]["created_at"]) == kept.created_at
    assert _allowed_names(db, project) == ["gemma3:270m", "qwen2.5:0.5b"]
    db.refresh(project)
    assert project.updated_at == updated_at


def test_update_project_llm_models_not_in_ollama(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_ollama: FakeOllamaClient,
) -> None:
    """Ollama にないモデルを新しく許可しようとしたら 400。許可は変えない。"""
    fake_ollama.models = [ollama_model("qwen2.5:0.5b")]
    project = create_project()

    response = client.put(
        f"/api/admin/projects/{project.id}/llm-models",
        json={"names": ["qwen2.5:0.5b", "x:1b", "a:1b"]},
    )

    assert response.status_code == 400
    assert response.json() == {"detail": "Ollama にないモデルは許可できません：a:1b、x:1b"}
    assert _allowed_names(db, project) == []


def test_update_project_llm_models_keep_without_ollama(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    allow_llm_model: LlmModelAllower,
    fake_ollama: FakeOllamaClient,
) -> None:
    """許可を外す・残すだけなら Ollama を呼ばない（Ollama から消えたモデルの許可も残せる）。"""
    fake_ollama.unavailable = True
    project = create_project()
    allow_llm_model(project, "removed:1b")
    allow_llm_model(project, "qwen2.5:0.5b")

    response = client.put(
        f"/api/admin/projects/{project.id}/llm-models", json={"names": ["removed:1b"]}
    )

    assert response.status_code == 200
    assert [model["name"] for model in response.json()] == ["removed:1b"]
    assert fake_ollama.list_models_calls == 0


def test_update_project_llm_models_clear(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    allow_llm_model: LlmModelAllower,
    fake_ollama: FakeOllamaClient,
) -> None:
    """空の配列なら、すべての許可を外す。"""
    project = create_project()
    allow_llm_model(project, "qwen2.5:0.5b")

    response = client.put(f"/api/admin/projects/{project.id}/llm-models", json={"names": []})

    assert response.status_code == 200
    assert response.json() == []
    assert _allowed_names(db, project) == []


def test_update_project_llm_models_ollama_unavailable(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_ollama: FakeOllamaClient,
) -> None:
    """新しく許可するモデルがあり、Ollama に接続できなければ 503。"""
    fake_ollama.unavailable = True
    project = create_project()

    response = client.put(
        f"/api/admin/projects/{project.id}/llm-models", json={"names": ["qwen2.5:0.5b"]}
    )

    assert response.status_code == 503
    assert response.json() == OLLAMA_UNAVAILABLE
    assert _allowed_names(db, project) == []


def test_update_project_llm_models_not_found(
    client: TestClient, admin: User, fake_ollama: FakeOllamaClient
) -> None:
    """プロジェクトがなければ 404。"""
    response = client.put("/api/admin/projects/999/llm-models", json={"names": []})

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


@pytest.mark.parametrize(
    "names",
    [
        [""],
        ["a" * 201],
        ["a\x00b"],
        [f"m{i}" for i in range(51)],
        None,
    ],
    ids=["empty", "too-long", "nul", "too-many", "null"],
)
def test_update_project_llm_models_invalid(
    client: TestClient,
    admin: User,
    create_project: ProjectFactory,
    fake_ollama: FakeOllamaClient,
    names: list[str] | None,
) -> None:
    """名前が 1〜200 文字でない・NUL 文字・51件以上・null は 422。"""
    project = create_project()

    response = client.put(f"/api/admin/projects/{project.id}/llm-models", json={"names": names})

    assert response.status_code == 422


def test_update_project_llm_models_max(
    client: TestClient,
    admin: User,
    create_project: ProjectFactory,
    fake_ollama: FakeOllamaClient,
) -> None:
    """名前は 200 文字、件数は 50 件まで許可できる。"""
    names = ["a" * 200] + [f"m{i:02d}" for i in range(49)]
    fake_ollama.models = [ollama_model(name) for name in names]
    project = create_project()

    response = client.put(f"/api/admin/projects/{project.id}/llm-models", json={"names": names})

    assert response.status_code == 200
    assert len(response.json()) == 50


def test_update_project_llm_models_keep_missing_and_add(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    allow_llm_model: LlmModelAllower,
    fake_ollama: FakeOllamaClient,
) -> None:
    """Ollama から消えたモデルの許可を残したまま、Ollama にある別のモデルを新しく許可できる。"""
    fake_ollama.models = [ollama_model("qwen2.5:0.5b")]
    project = create_project()
    allow_llm_model(project, "removed:1b")

    response = client.put(
        f"/api/admin/projects/{project.id}/llm-models",
        json={"names": ["removed:1b", "qwen2.5:0.5b"]},
    )

    assert response.status_code == 200
    assert [model["name"] for model in response.json()] == ["qwen2.5:0.5b", "removed:1b"]
    assert fake_ollama.list_models_calls == 1


def test_replace_project_llm_models_concurrent_change(
    db: Session,
    create_project: ProjectFactory,
    allow_llm_model: LlmModelAllower,
) -> None:
    """確かめたあとにほかの設定で許可が外され、確かめていないモデルを追加することになったら、

    ConcurrentChangeError にして何も変えない（API は 409）。
    """
    project = create_project()
    allow_llm_model(project, "gemma3:270m")

    # 呼び出し側は removed:1b を「残す」と判断して Ollama で確かめなかったが、今は許可していない
    with pytest.raises(llm_models_service.ConcurrentChangeError):
        llm_models_service.replace_project_llm_models(
            db,
            AuditActor(user_id=1, login_id="admin"),
            project.id,
            ["removed:1b", "qwen2.5:0.5b"],
            {"qwen2.5:0.5b"},
        )

    assert _allowed_names(db, project) == ["gemma3:270m"]
