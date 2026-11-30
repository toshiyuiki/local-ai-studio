"""プロジェクトへのナレッジの割り当て（/api/admin/projects/{id}/knowledge-bases）と、
GET /api/projects/{id} の knowledge_bases のテスト。22_api_rag.md の「3.」「5.」。

権限（一般ユーザーの 403・ログインしていない 401）は test_admin_knowledge_bases.py で確かめる。
"""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.base import BIGINT_MAX
from app.models import ProjectKnowledgeBase, User
from tests.conftest import (
    PROJECT_NOT_FOUND,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    assign_knowledge_base,
    login_as,
    make_knowledge_base,
    parse_datetime,
)


def _path(project_id: int) -> str:
    return f"/api/admin/projects/{project_id}/knowledge-bases"


def _assigned_ids(db: Session, project_id: int) -> list[int]:
    db.expire_all()
    return sorted(
        db.scalars(
            select(ProjectKnowledgeBase.knowledge_base_id).where(
                ProjectKnowledgeBase.project_id == project_id
            )
        ).all()
    )


# ---- GET ----


def test_list_project_knowledge_bases(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """割り当てたナレッジ（アーカイブも含む）を名前の順に返す。created_at は割り当てた日時。"""
    project = create_project()
    other_project = create_project(name="ほか")
    b = make_knowledge_base(db, name="B")
    a = make_knowledge_base(db, name="A", is_archived=True)
    make_knowledge_base(db, name="C")
    assigned_at = datetime(2026, 11, 19, 1, 0, tzinfo=UTC)
    assign_knowledge_base(db, project, b, assigned_at)
    assign_knowledge_base(db, project, a, assigned_at)
    assign_knowledge_base(db, other_project, b)

    response = client.get(_path(project.id))

    assert response.status_code == 200
    body = response.json()
    assert [(item["id"], item["name"], item["is_archived"]) for item in body] == [
        (a.id, "A", True),
        (b.id, "B", False),
    ]
    assert all(parse_datetime(item["created_at"]) == assigned_at for item in body)


def test_list_project_knowledge_bases_not_found(client: TestClient, admin: User) -> None:
    """プロジェクトがなければ 404。"""
    response = client.get(_path(999))

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


# ---- PUT ----


def test_replace_project_knowledge_bases(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """送った一覧で置き換える。残すナレッジは割り当てた日時をそのまま残す。重なった ID は1つに。"""
    project = create_project()
    kept = make_knowledge_base(db, name="残す")
    removed = make_knowledge_base(db, name="外す")
    added = make_knowledge_base(db, name="足す")
    old = datetime.now(UTC) - timedelta(days=1)
    assign_knowledge_base(db, project, kept, old)
    assign_knowledge_base(db, project, removed, old)
    old_project_updated_at = project.updated_at

    response = client.put(
        _path(project.id), json={"knowledge_base_ids": [added.id, kept.id, added.id]}
    )

    assert response.status_code == 200
    body = response.json()
    assert [item["name"] for item in body] == ["残す", "足す"]
    assert parse_datetime(body[0]["created_at"]) == old
    assert parse_datetime(body[1]["created_at"]) > old
    assert _assigned_ids(db, project.id) == sorted([kept.id, added.id])
    # プロジェクトの updated_at は変えない
    db.refresh(project)
    assert project.updated_at == old_project_updated_at


def test_replace_project_knowledge_bases_empty(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """空の配列なら、すべて外す。"""
    project = create_project()
    assign_knowledge_base(db, project, make_knowledge_base(db))

    response = client.put(_path(project.id), json={"knowledge_base_ids": []})

    assert response.status_code == 200
    assert response.json() == []
    assert _assigned_ids(db, project.id) == []


def test_replace_project_knowledge_bases_not_exist(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """存在しない ID があれば 400（ID の小さい順）。割り当ては変えない。"""
    project = create_project()
    kb = make_knowledge_base(db)
    assign_knowledge_base(db, project, kb)

    response = client.put(_path(project.id), json={"knowledge_base_ids": [5, kb.id, 3]})

    assert response.status_code == 400
    assert response.json() == {"detail": "存在しないナレッジがあります：3、5"}
    assert _assigned_ids(db, project.id) == [kb.id]


def test_replace_project_knowledge_bases_archived(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """アーカイブしたナレッジを新しく割り当てようとしたら 400（名前の順）。"""
    project = create_project()
    b = make_knowledge_base(db, name="B", is_archived=True)
    a = make_knowledge_base(db, name="A", is_archived=True)
    ok = make_knowledge_base(db, name="C")

    response = client.put(_path(project.id), json={"knowledge_base_ids": [b.id, ok.id, a.id]})

    assert response.status_code == 400
    assert response.json() == {"detail": "アーカイブしたナレッジは割り当てられません：A、B"}
    assert _assigned_ids(db, project.id) == []


def test_replace_project_knowledge_bases_keep_archived(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """今の割り当てを残すだけなら、アーカイブ済みでもよい。"""
    project = create_project()
    archived = make_knowledge_base(db, name="A", is_archived=True)
    added = make_knowledge_base(db, name="B")
    assign_knowledge_base(db, project, archived)

    response = client.put(_path(project.id), json={"knowledge_base_ids": [archived.id, added.id]})

    assert response.status_code == 200
    assert [item["id"] for item in response.json()] == [archived.id, added.id]


def test_replace_project_knowledge_bases_archived_project(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """アーカイブしたプロジェクトでも使える。"""
    project = create_project(is_archived=True)
    kb = make_knowledge_base(db)

    response = client.put(_path(project.id), json={"knowledge_base_ids": [kb.id]})

    assert response.status_code == 200
    assert _assigned_ids(db, project.id) == [kb.id]


def test_replace_project_knowledge_bases_project_not_found(client: TestClient, admin: User) -> None:
    """プロジェクトがなければ 404。"""
    response = client.put(_path(999), json={"knowledge_base_ids": []})

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"knowledge_base_ids": None},
        {"knowledge_base_ids": [0]},
        {"knowledge_base_ids": [BIGINT_MAX + 1]},
        {"knowledge_base_ids": ["a"]},
        {"knowledge_base_ids": list(range(1, 52))},
    ],
)
def test_replace_project_knowledge_bases_invalid(
    client: TestClient,
    admin: User,
    create_project: ProjectFactory,
    body: dict[str, object],
) -> None:
    """ID の範囲外・51 件以上などは 422。"""
    project = create_project()

    response = client.put(_path(project.id), json=body)

    assert response.status_code == 422


def test_replace_project_knowledge_bases_max_count(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """50 件までは割り当てられる。"""
    project = create_project()
    ids = [make_knowledge_base(db, name=f"K{i:02}").id for i in range(50)]

    response = client.put(_path(project.id), json={"knowledge_base_ids": ids})

    assert response.status_code == 200
    assert len(response.json()) == 50


# ---- GET /api/projects/{project_id} の knowledge_bases ----


def test_project_knowledge_bases_for_member(
    client: TestClient,
    db: Session,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """割り当てた、アーカイブしていないナレッジを名前の順に返す。RAG が無効でも返す。"""
    user = create_user()
    project = create_project(rag=False)
    add_member(project, user)
    b = make_knowledge_base(db, name="B", description="Bの説明")
    a = make_knowledge_base(db, name="A", description="")
    archived = make_knowledge_base(db, name="0", is_archived=True)
    make_knowledge_base(db, name="割り当てていない")
    for kb in (b, a, archived):
        assign_knowledge_base(db, project, kb)
    login_as(client, "yamada")

    response = client.get(f"/api/projects/{project.id}")

    assert response.status_code == 200
    assert response.json()["knowledge_bases"] == [
        {"id": a.id, "name": "A", "description": ""},
        {"id": b.id, "name": "B", "description": "Bの説明"},
    ]
