"""プロジェクトへの画像ライブラリの割り当て（/api/admin/projects/{id}/image-libraries）と、
GET /api/projects/{id} の image_libraries のテスト。25_api_image_search.md の「3.」「5.」。

権限（一般ユーザーの 403・ログインしていない 401）は test_admin_image_libraries.py で確かめる。
"""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.base import BIGINT_MAX
from app.models import AuditLog, ProjectImageLibrary, User
from tests.conftest import (
    PROJECT_NOT_FOUND,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    assign_image_library,
    login_as,
    make_image_library,
    parse_datetime,
)


def _path(project_id: int) -> str:
    return f"/api/admin/projects/{project_id}/image-libraries"


def _assigned_ids(db: Session, project_id: int) -> list[int]:
    db.expire_all()
    return sorted(
        db.scalars(
            select(ProjectImageLibrary.library_id).where(
                ProjectImageLibrary.project_id == project_id
            )
        ).all()
    )


def _audit_details(db: Session) -> list[tuple[str, int | None, dict[str, object]]]:
    db.expire_all()
    return [
        (row.action, row.project_id, row.detail)
        for row in db.scalars(
            select(AuditLog)
            .where(AuditLog.action == "admin.project_image_libraries.update")
            .order_by(AuditLog.id)
        )
    ]


# ---- GET ----


def test_list_project_image_libraries(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """割り当てたライブラリ（アーカイブも含む）を名前の順に返す。created_at は割り当てた日時。"""
    project = create_project()
    other_project = create_project(name="ほか")
    b = make_image_library(db, name="B")
    a = make_image_library(db, name="A", is_archived=True)
    make_image_library(db, name="C")
    assigned_at = datetime(2026, 11, 25, 1, 0, tzinfo=UTC)
    assign_image_library(db, project, b, assigned_at)
    assign_image_library(db, project, a, assigned_at)
    assign_image_library(db, other_project, b)

    response = client.get(_path(project.id))

    assert response.status_code == 200
    body = response.json()
    assert body == [
        {"id": a.id, "name": "A", "is_archived": True, "created_at": body[0]["created_at"]},
        {"id": b.id, "name": "B", "is_archived": False, "created_at": body[1]["created_at"]},
    ]
    assert all(parse_datetime(item["created_at"]) == assigned_at for item in body)


def test_list_project_image_libraries_not_found(client: TestClient, admin: User) -> None:
    """プロジェクトがなければ 404。"""
    response = client.get(_path(999))

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


# ---- PUT ----


def test_replace_project_image_libraries(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """送った一覧で置き換える。残すライブラリは割り当てた日時をそのまま残す。重なった ID は1つに。

    追加・削除した ID を操作ログに記録する。
    """
    project = create_project()
    kept = make_image_library(db, name="残す")
    removed = make_image_library(db, name="外す")
    added = make_image_library(db, name="足す")
    old = datetime.now(UTC) - timedelta(days=1)
    assign_image_library(db, project, kept, old)
    assign_image_library(db, project, removed, old)
    old_project_updated_at = project.updated_at

    response = client.put(_path(project.id), json={"library_ids": [added.id, kept.id, added.id]})

    assert response.status_code == 200
    body = response.json()
    assert [item["name"] for item in body] == ["残す", "足す"]
    assert parse_datetime(body[0]["created_at"]) == old
    assert parse_datetime(body[1]["created_at"]) > old
    assert _assigned_ids(db, project.id) == sorted([kept.id, added.id])
    # プロジェクトの updated_at は変えない
    db.refresh(project)
    assert project.updated_at == old_project_updated_at
    assert _audit_details(db) == [
        (
            "admin.project_image_libraries.update",
            project.id,
            {"added": [added.id], "removed": [removed.id]},
        )
    ]


def test_replace_project_image_libraries_unchanged(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """追加・削除がなければ操作ログを記録しない。"""
    project = create_project()
    library = make_image_library(db)
    assign_image_library(db, project, library)

    response = client.put(_path(project.id), json={"library_ids": [library.id]})

    assert response.status_code == 200
    assert _audit_details(db) == []


def test_replace_project_image_libraries_empty(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """空の配列なら、すべて外す。"""
    project = create_project()
    assign_image_library(db, project, make_image_library(db))

    response = client.put(_path(project.id), json={"library_ids": []})

    assert response.status_code == 200
    assert response.json() == []
    assert _assigned_ids(db, project.id) == []


def test_replace_project_image_libraries_not_exist(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """存在しない ID があれば 400（ID の小さい順）。割り当ては変えず、操作ログも記録しない。"""
    project = create_project()
    library = make_image_library(db)
    assign_image_library(db, project, library)

    response = client.put(_path(project.id), json={"library_ids": [5, library.id, 3]})

    assert response.status_code == 400
    assert response.json() == {"detail": "存在しない画像ライブラリがあります：3、5"}
    assert _assigned_ids(db, project.id) == [library.id]
    assert _audit_details(db) == []


def test_replace_project_image_libraries_archived(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """アーカイブしたライブラリを新しく割り当てようとしたら 400（名前の順）。"""
    project = create_project()
    b = make_image_library(db, name="B", is_archived=True)
    a = make_image_library(db, name="A", is_archived=True)
    ok = make_image_library(db, name="C")

    response = client.put(_path(project.id), json={"library_ids": [b.id, ok.id, a.id]})

    assert response.status_code == 400
    assert response.json() == {"detail": "アーカイブした画像ライブラリは割り当てられません：A、B"}
    assert _assigned_ids(db, project.id) == []


def test_replace_project_image_libraries_keep_archived(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """今の割り当てを残すだけなら、アーカイブ済みでもよい。"""
    project = create_project()
    archived = make_image_library(db, name="A", is_archived=True)
    added = make_image_library(db, name="B")
    assign_image_library(db, project, archived)

    response = client.put(_path(project.id), json={"library_ids": [archived.id, added.id]})

    assert response.status_code == 200
    assert [item["id"] for item in response.json()] == [archived.id, added.id]


def test_replace_project_image_libraries_archived_project(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """アーカイブしたプロジェクトでも使える。"""
    project = create_project(is_archived=True)
    library = make_image_library(db)

    response = client.put(_path(project.id), json={"library_ids": [library.id]})

    assert response.status_code == 200
    assert _assigned_ids(db, project.id) == [library.id]


def test_replace_project_image_libraries_project_not_found(client: TestClient, admin: User) -> None:
    """プロジェクトがなければ 404。"""
    response = client.put(_path(999), json={"library_ids": []})

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"library_ids": None},
        {"library_ids": [0]},
        {"library_ids": [BIGINT_MAX + 1]},
        {"library_ids": ["a"]},
        {"library_ids": list(range(1, 52))},
    ],
)
def test_replace_project_image_libraries_invalid(
    client: TestClient,
    admin: User,
    create_project: ProjectFactory,
    body: dict[str, object],
) -> None:
    """ID の範囲外・51 件以上などは 422。"""
    project = create_project()

    response = client.put(_path(project.id), json=body)

    assert response.status_code == 422


def test_replace_project_image_libraries_max_count(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """50 件までは割り当てられる。"""
    project = create_project()
    ids = [make_image_library(db, name=f"L{i:02}").id for i in range(50)]

    response = client.put(_path(project.id), json={"library_ids": ids})

    assert response.status_code == 200
    assert len(response.json()) == 50


# ---- GET /api/projects/{project_id} の image_libraries ----


def test_project_image_libraries_for_member(
    client: TestClient,
    db: Session,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
) -> None:
    """割り当てた、アーカイブしていないライブラリを名前の順に返す。画像検索が無効でも返す。"""
    user = create_user()
    project = create_project(image_search=False)
    add_member(project, user)
    b = make_image_library(db, name="B", description="Bの説明")
    a = make_image_library(db, name="A", description="")
    archived = make_image_library(db, name="0", is_archived=True)
    make_image_library(db, name="割り当てていない")
    for library in (b, a, archived):
        assign_image_library(db, project, library)
    login_as(client, "yamada")

    response = client.get(f"/api/projects/{project.id}")

    assert response.status_code == 200
    assert response.json()["features"]["image_search"] is False
    assert response.json()["image_libraries"] == [
        {"id": a.id, "name": "A", "description": ""},
        {"id": b.id, "name": "B", "description": "Bの説明"},
    ]
