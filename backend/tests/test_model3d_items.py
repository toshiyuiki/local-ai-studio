"""3D モデルの API（/api/projects/{project_id}/model3d-items...・model3d-guide）のテスト。
26_api_model3d.md の「4.」〜「6.」「8.」。forma-runner は偽物に差し替える。
"""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, Model3dItem, Project, User
from tests.conftest import (
    CHAT_DISABLED,
    JSON_HEADERS,
    PROJECT_NOT_FOUND,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    login_as,
)
from tests.fake_forma_runner import (
    FAKE_GLB,
    FAKE_GUIDE,
    FAKE_PREVIEW_PNG,
    FAKE_STL,
    FakeFormaRunnerClient,
)

FEATURE_DISABLED = CHAT_DISABLED
ITEM_NOT_FOUND = {"detail": "3D モデルが見つかりません"}
UNAVAILABLE = {"detail": "3D モデルを作るサービスに接続できません"}
SCRIPT = 'mug = cyl(0.04, 0.1, z0=0) | shell(0.004, open_top=true)\n  | mat("clay")'


@pytest.fixture
def member(create_user: UserFactory) -> User:
    """3D モデルを使うユーザー（login_id は yamada）。"""
    return create_user()


@pytest.fixture
def other(create_user: UserFactory) -> User:
    """同じプロジェクトのほかのユーザー。"""
    return create_user(login_id="suzuki", display_name="鈴木")


@pytest.fixture
def project(
    create_project: ProjectFactory, add_member: MemberFactory, member: User, other: User
) -> Project:
    """3D モデルが有効で、member と other が参加しているプロジェクト。"""
    project = create_project(model3d=True)
    add_member(project, member)
    add_member(project, other)
    return project


@pytest.fixture
def logged_in(
    client: TestClient, member: User, fake_forma_runner: FakeFormaRunnerClient
) -> TestClient:
    """member でログインした client（forma-runner は偽物）。"""
    login_as(client, member.login_id)
    return client


def items_url(project: Project | int) -> str:
    project_id = project if isinstance(project, int) else project.id
    return f"/api/projects/{project_id}/model3d-items"


def item_url(project: Project | int, item_id: int) -> str:
    return f"{items_url(project)}/{item_id}"


def create(client: TestClient, project: Project, **body: object) -> dict:
    """3D モデルを作り、応答の本文を返す（201 であることを確かめる）。"""
    response = client.post(items_url(project), json={"script": SCRIPT, **body})
    assert response.status_code == 201, response.text
    return response.json()


def model3d_logs(db: Session) -> list[AuditLog]:
    db.expire_all()
    return list(
        db.scalars(
            select(AuditLog).where(AuditLog.action.startswith("model3d.")).order_by(AuditLog.id)
        )
    )


def saved_items(db: Session) -> list[Model3dItem]:
    db.expire_all()
    return list(db.scalars(select(Model3dItem).order_by(Model3dItem.id)))


# ---- 作成 ----


def test_create(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    fake_forma_runner: FakeFormaRunnerClient,
) -> None:
    """台本を forma-runner に送り、成功したら保存して 201 で返す。名前の前後の空白は除く。"""
    body = create(logged_in, project, title="  マグカップ  ")

    assert fake_forma_runner.scripts == [SCRIPT]
    assert body == {
        "id": body["id"],
        "title": "マグカップ",
        "script": SCRIPT,
        "size": [0.116, 0.08, 0.1],
        "vertex_count": 410,
        "face_count": 820,
        "components": 1,
        "watertight": True,
        "warnings": ["part 'mug' has 1 micro-sliver faces"],
        "glb_size": len(FAKE_GLB),
        "elapsed_ms": 16,
        "forma_version": "0.4.2",
        "created_at": body["created_at"],
    }
    [item] = saved_items(db)
    assert item.id == body["id"]
    assert (item.project_id, item.user_id) == (project.id, member.id)
    assert item.glb == FAKE_GLB
    assert item.preview_png == FAKE_PREVIEW_PNG
    assert (item.size_x, item.size_y, item.size_z) == (0.116, 0.08, 0.1)
    assert item.deleted_at is None


def test_create_records_audit_log(
    logged_in: TestClient, db: Session, project: Project, member: User
) -> None:
    """作成は操作ログに残す（名前・台本は入れない）。"""
    body = create(logged_in, project, title="マグカップ")

    [log] = model3d_logs(db)
    assert log.action == "model3d.item.create"
    assert (log.user_id, log.login_id) == (member.id, member.login_id)
    assert log.project_id == project.id
    assert (log.target_type, log.target_id) == ("model3d_item", body["id"])
    assert log.detail == {"glb_size": len(FAKE_GLB)}


def test_create_title_defaults_to_empty(logged_in: TestClient, project: Project) -> None:
    assert create(logged_in, project)["title"] == ""


def test_create_reports_separated_components(
    logged_in: TestClient, project: Project, fake_forma_runner: FakeFormaRunnerClient
) -> None:
    """部品が離れていても保存する（数を返すだけ）。"""
    fake_forma_runner.components = 21
    assert create(logged_in, project)["components"] == 21


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"script": ""},
        {"script": "  \n\t"},
        {"script": "a = box(1, 1, 1)\x00"},
        {"script": "#" * 20_001},
        {"script": 123},
        {"script": SCRIPT, "title": "あ" * 101},
        {"script": SCRIPT, "title": "名前\x00"},
        {"script": SCRIPT, "title": None},
    ],
)
def test_create_validation(
    logged_in: TestClient,
    db: Session,
    project: Project,
    fake_forma_runner: FakeFormaRunnerClient,
    body: dict,
) -> None:
    """入力の誤りは 422。forma-runner は呼ばない。"""
    response = logged_in.post(items_url(project), json=body)

    assert response.status_code == 422
    assert fake_forma_runner.scripts == []
    assert saved_items(db) == []


def test_create_boundaries(logged_in: TestClient, project: Project) -> None:
    """台本は 20,000 文字まで、名前は（前後の空白を除いて）100 文字まで。"""
    script = "a = box(1, 1, 1)\n" + "#" * (20_000 - 17)
    assert create(logged_in, project, script=script)["script"] == script
    assert create(logged_in, project, title=" " + "あ" * 100 + " ")["title"] == "あ" * 100


@pytest.mark.parametrize(
    ("code", "message", "detail"),
    [
        (
            "script_error",
            "line 2: expected RParen, got Eof",
            "台本にエラーがあります：line 2: expected RParen, got Eof",
        ),
        (
            "load_not_allowed",
            "load・import は使えません",
            "load・import は使えません（ファイルの読み込みはできません）",
        ),
        (
            "timeout",
            "計算が 10 秒を超えたため止めました",
            "計算が 10 秒以内に終わりませんでした。"
            "くり抜き（cut）の数を減らすなど、台本を軽くしてください",
        ),
        (
            "too_large",
            "できた GLB が 10MB を超えました",
            "できた 3D モデルが大きすぎます（10MB まで）。"
            "分割数（segs）や細分化（subsurf）を減らしてください",
        ),
        (
            "crashed",
            "Forma が異常終了しました（終了コード -6）",
            "3D モデルを作れませんでした"
            "（計算が異常終了しました。メモリの上限を超えた可能性があります）",
        ),
    ],
)
def test_create_script_errors(
    logged_in: TestClient,
    db: Session,
    project: Project,
    fake_forma_runner: FakeFormaRunnerClient,
    code: str,
    message: str,
    detail: str,
) -> None:
    """forma-runner の 400 は、code ごとの文の 400 にする。保存も操作ログもしない。"""
    fake_forma_runner.script_error = (code, message)

    response = logged_in.post(items_url(project), json={"script": SCRIPT})

    assert response.status_code == 400
    assert response.json() == {"detail": detail}
    assert saved_items(db) == []
    assert model3d_logs(db) == []


@pytest.mark.parametrize("state", ["unavailable", "broken"])
def test_create_forma_runner_unavailable(
    logged_in: TestClient,
    db: Session,
    project: Project,
    fake_forma_runner: FakeFormaRunnerClient,
    state: str,
) -> None:
    """接続できない・想定しない応答は 503。保存も操作ログもしない。"""
    setattr(fake_forma_runner, state, True)

    response = logged_in.post(items_url(project), json={"script": SCRIPT})

    assert response.status_code == 503
    assert response.json() == UNAVAILABLE
    assert saved_items(db) == []
    assert model3d_logs(db) == []


# ---- 共通の確認 ----


def test_not_logged_in(client: TestClient, project: Project) -> None:
    assert client.get(items_url(project)).status_code == 401
    assert client.post(items_url(project), json={"script": SCRIPT}).status_code == 401


def test_not_member(
    client: TestClient,
    create_user: UserFactory,
    project: Project,
    fake_forma_runner: FakeFormaRunnerClient,
) -> None:
    """参加していないプロジェクトは 404（管理者も同じ）。"""
    create_user(login_id="admin1", role="admin")
    login_as(client, "admin1")

    assert client.get(items_url(project)).json() == PROJECT_NOT_FOUND
    response = client.post(items_url(project), json={"script": SCRIPT})
    assert response.status_code == 404
    assert client.get(f"/api/projects/{project.id}/model3d-guide").status_code == 404
    assert fake_forma_runner.scripts == []


def test_common_checks_before_validation(
    logged_in: TestClient,
    client: TestClient,
    db: Session,
    create_user: UserFactory,
    project: Project,
) -> None:
    """作成の確認の順番：共通の確認（404・403）が、本文の誤り（422）より先。"""
    bad_body = {"script": ""}
    project.model3d_enabled = False
    db.commit()
    response = logged_in.post(items_url(project), json=bad_body)
    assert response.status_code == 403
    assert response.json() == FEATURE_DISABLED

    create_user(login_id="outsider")
    login_as(client, "outsider")
    response = client.post(items_url(project), json=bad_body)
    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_archived_project(logged_in: TestClient, db: Session, project: Project) -> None:
    project.is_archived = True
    db.commit()

    response = logged_in.get(items_url(project))
    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_feature_disabled(
    logged_in: TestClient,
    db: Session,
    project: Project,
    fake_forma_runner: FakeFormaRunnerClient,
) -> None:
    """3D モデルが無効なプロジェクトは 403。無効にしたあとは、過去の 3D モデルも見られない。"""
    item_id = create(logged_in, project)["id"]
    project.model3d_enabled = False
    db.commit()

    for response in (
        logged_in.get(items_url(project)),
        logged_in.post(items_url(project), json={"script": SCRIPT}),
        logged_in.get(item_url(project, item_id)),
        logged_in.patch(item_url(project, item_id), json={"title": "x"}),
        logged_in.delete(item_url(project, item_id), headers=JSON_HEADERS),
        logged_in.get(f"{item_url(project, item_id)}/preview"),
        logged_in.get(f"{item_url(project, item_id)}/glb"),
        logged_in.get(f"{item_url(project, item_id)}/stl"),
        logged_in.get(f"/api/projects/{project.id}/model3d-guide"),
    ):
        assert response.status_code == 403
        assert response.json() == FEATURE_DISABLED
    assert len(fake_forma_runner.scripts) == 1


@pytest.mark.parametrize("item_id", ["0", "9223372036854775808", "abc"])
def test_item_id_out_of_range(logged_in: TestClient, project: Project, item_id: str) -> None:
    assert logged_in.get(f"{items_url(project)}/{item_id}").status_code == 422


# ---- 一覧・1 件 ----


def test_list(logged_in: TestClient, client: TestClient, project: Project, other: User) -> None:
    """自分の 3D モデルを新しい順に返す。台本は含めない。ほかのユーザーのものは含めない。"""
    first = create(logged_in, project, title="1 つ目")
    second = create(logged_in, project, title="2 つ目")
    login_as(client, other.login_id)
    create(client, project, title="ほかの人")
    login_as(client, "yamada")

    response = logged_in.get(items_url(project))

    assert response.status_code == 200
    body = response.json()
    assert [item["id"] for item in body] == [second["id"], first["id"]]
    assert "script" not in body[0]
    expected = {key: value for key, value in second.items() if key != "script"}
    assert body[0] == expected


def test_list_excludes_other_projects(
    logged_in: TestClient,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    member: User,
    project: Project,
) -> None:
    other_project = create_project(name="ほかのプロジェクト", model3d=True)
    add_member(other_project, member)
    create(logged_in, other_project)

    assert logged_in.get(items_url(project)).json() == []


def test_get(logged_in: TestClient, project: Project) -> None:
    created = create(logged_in, project, title="マグカップ")

    response = logged_in.get(item_url(project, created["id"]))

    assert response.status_code == 200
    assert response.json() == created


def test_get_not_found(
    logged_in: TestClient,
    client: TestClient,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    member: User,
    other: User,
    project: Project,
    fake_forma_runner: FakeFormaRunnerClient,
) -> None:
    """ほかのユーザーのもの・ほかのプロジェクトのもの・ないものは 404。"""
    mine = create(logged_in, project)
    other_project = create_project(name="ほかのプロジェクト", model3d=True)
    add_member(other_project, member)
    in_other_project = create(logged_in, other_project)
    login_as(client, other.login_id)
    theirs = create(client, project)
    login_as(client, member.login_id)

    for item_id in (theirs["id"], in_other_project["id"], mine["id"] + 100):
        url = item_url(project, item_id)
        # ファイルの取得（preview・glb・stl）は get_my_item を通らないため、それぞれ確かめる
        for path in ("", "/preview", "/glb", "/stl"):
            response = logged_in.get(f"{url}{path}")
            assert response.status_code == 404, path
            assert response.json() == ITEM_NOT_FOUND
    # 他人のもの・ないものでは、STL を作るために forma-runner を呼ばない
    assert fake_forma_runner.converted == []


# ---- 名前の変更・削除 ----


def test_rename(logged_in: TestClient, db: Session, project: Project, member: User) -> None:
    created = create(logged_in, project, title="前の名前")

    response = logged_in.patch(item_url(project, created["id"]), json={"title": "  新しい名前 "})

    assert response.status_code == 200
    assert response.json() == {**created, "title": "新しい名前"}
    [item] = saved_items(db)
    assert item.title == "新しい名前"
    assert item.script == SCRIPT
    log = model3d_logs(db)[-1]
    assert log.action == "model3d.item.update"
    assert (log.target_type, log.target_id) == ("model3d_item", created["id"])
    assert log.detail == {}


@pytest.mark.parametrize("body", [{}, {"title": None}, {"title": "あ" * 101}, {"title": "\x00"}])
def test_rename_validation(logged_in: TestClient, project: Project, body: dict) -> None:
    created = create(logged_in, project)
    assert logged_in.patch(item_url(project, created["id"]), json=body).status_code == 422


def test_rename_ignores_script(logged_in: TestClient, db: Session, project: Project) -> None:
    """台本は変えられない（送っても無視する）。"""
    created = create(logged_in, project)
    response = logged_in.patch(
        item_url(project, created["id"]), json={"title": "x", "script": "a = 1"}
    )
    assert response.status_code == 200
    assert response.json()["script"] == SCRIPT
    assert saved_items(db)[0].script == SCRIPT


def test_delete(logged_in: TestClient, db: Session, project: Project, member: User) -> None:
    """削除した日時を入れるだけでデータは残す。削除したものは、どの API からも 404。"""
    created = create(logged_in, project)
    url = item_url(project, created["id"])

    response = logged_in.delete(url, headers=JSON_HEADERS)

    assert response.status_code == 204
    [item] = saved_items(db)
    assert item.deleted_at is not None
    assert item.glb == FAKE_GLB
    log = model3d_logs(db)[-1]
    assert log.action == "model3d.item.delete"
    assert (log.target_type, log.target_id, log.detail) == ("model3d_item", created["id"], {})
    assert logged_in.get(items_url(project)).json() == []
    for response in (
        logged_in.get(url),
        logged_in.patch(url, json={"title": "x"}),
        logged_in.delete(url, headers=JSON_HEADERS),
        logged_in.get(f"{url}/preview"),
        logged_in.get(f"{url}/glb"),
        logged_in.get(f"{url}/stl"),
    ):
        assert response.status_code == 404
        assert response.json() == ITEM_NOT_FOUND


def test_delete_other_users_item(
    logged_in: TestClient, client: TestClient, db: Session, project: Project, other: User
) -> None:
    login_as(client, other.login_id)
    theirs = create(client, project)
    login_as(client, "yamada")

    response = logged_in.delete(item_url(project, theirs["id"]), headers=JSON_HEADERS)

    assert response.status_code == 404
    assert saved_items(db)[0].deleted_at is None


# ---- ファイル ----


@pytest.mark.parametrize(
    ("name", "content_type", "data"),
    [("preview", "image/png", FAKE_PREVIEW_PNG), ("glb", "model/gltf-binary", FAKE_GLB)],
)
def test_get_file(
    logged_in: TestClient, project: Project, name: str, content_type: str, data: bytes
) -> None:
    created = create(logged_in, project)

    response = logged_in.get(f"{item_url(project, created['id'])}/{name}")

    assert response.status_code == 200
    assert response.headers["content-type"] == content_type
    assert response.headers["cache-control"] == "private, max-age=86400"
    assert "content-disposition" not in response.headers
    assert response.content == data


def test_get_stl(
    logged_in: TestClient, project: Project, fake_forma_runner: FakeFormaRunnerClient
) -> None:
    """STL は保存した GLB から forma-runner で作る。"""
    created = create(logged_in, project)

    response = logged_in.get(f"{item_url(project, created['id'])}/stl")

    assert response.status_code == 200
    assert response.headers["content-type"] == "model/stl"
    assert response.headers["cache-control"] == "private, max-age=86400"
    assert response.content == FAKE_STL
    assert fake_forma_runner.converted == [FAKE_GLB]


@pytest.mark.parametrize("state", ["unavailable", "broken"])
def test_get_stl_unavailable(
    logged_in: TestClient,
    project: Project,
    fake_forma_runner: FakeFormaRunnerClient,
    state: str,
) -> None:
    created = create(logged_in, project)
    setattr(fake_forma_runner, state, True)

    response = logged_in.get(f"{item_url(project, created['id'])}/stl")

    assert response.status_code == 503
    assert response.json() == UNAVAILABLE


# ---- LLM 用の説明 ----


def test_get_guide(logged_in: TestClient, db: Session, project: Project) -> None:
    """forma-runner の説明をそのまま返す。見るだけの操作なので記録しない。"""
    response = logged_in.get(f"/api/projects/{project.id}/model3d-guide")

    assert response.status_code == 200
    assert response.headers["content-type"] == "text/plain; charset=utf-8"
    assert response.text == FAKE_GUIDE
    assert model3d_logs(db) == []


def test_get_guide_unavailable(
    logged_in: TestClient, project: Project, fake_forma_runner: FakeFormaRunnerClient
) -> None:
    fake_forma_runner.unavailable = True

    response = logged_in.get(f"/api/projects/{project.id}/model3d-guide")

    assert response.status_code == 503
    assert response.json() == UNAVAILABLE
