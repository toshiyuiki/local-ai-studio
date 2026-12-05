"""画像生成モデル・LoRA の管理の API のテスト（23_api_image.md の「3.」）。

- /api/admin/image-models、/api/admin/projects/{id}/image-models
- /api/admin/loras、/api/admin/projects/{id}/loras

2つは同じ決まりのため、どちらも同じテストで確かめる（Kind で切り替える）。
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import Project, ProjectImageModel, ProjectLora, User
from app.services import image_models as image_models_service
from app.services.audit import AuditActor
from tests.conftest import (
    COMFYUI_UNAVAILABLE,
    FORBIDDEN,
    JSON_HEADERS,
    PROJECT_NOT_FOUND,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    allow_image_model,
    allow_lora,
    login_as,
    parse_datetime,
)
from tests.fake_comfyui import FakeComfyUIClient


@dataclass(frozen=True)
class Kind:
    """画像生成モデルか LoRA か（API のパス・テーブル・偽物の一覧などの違い）。"""

    id: str
    # 一覧の API（/api/admin/image-models など）
    list_path: str
    # プロジェクトの許可の API のパスの最後（image-models など）
    project_path: str
    table: type[ProjectImageModel] | type[ProjectLora]
    allow: Callable[..., ProjectImageModel | ProjectLora]
    # ComfyUI にないものを許可しようとしたときのメッセージの前半
    not_in_comfyui: str

    def set_comfyui(self, fake: FakeComfyUIClient, names: list[str]) -> None:
        """偽物の ComfyUI にあるファイルを決める。"""
        if self.table is ProjectImageModel:
            fake.checkpoints = names
        else:
            fake.loras = names

    def path(self, project_id: int) -> str:
        return f"/api/admin/projects/{project_id}/{self.project_path}"


IMAGE_MODEL = Kind(
    id="image-model",
    list_path="/api/admin/image-models",
    project_path="image-models",
    table=ProjectImageModel,
    allow=allow_image_model,
    not_in_comfyui="ComfyUI にないモデルは許可できません：",
)
LORA = Kind(
    id="lora",
    list_path="/api/admin/loras",
    project_path="loras",
    table=ProjectLora,
    allow=allow_lora,
    not_in_comfyui="ComfyUI にない LoRA は許可できません：",
)
KINDS = pytest.mark.parametrize("kind", [IMAGE_MODEL, LORA], ids=lambda kind: kind.id)


def _allowed_names(db: Session, kind: Kind, project: Project) -> list[str]:
    db.expire_all()
    return list(
        db.scalars(
            select(kind.table.name)
            .where(kind.table.project_id == project.id)
            .order_by(kind.table.name)
        )
    )


# ---- 権限 ----


ENDPOINTS = [
    ("GET", "/api/admin/image-models", None),
    ("GET", "/api/admin/projects/1/image-models", None),
    ("PUT", "/api/admin/projects/1/image-models", {"names": []}),
    ("GET", "/api/admin/loras", None),
    ("GET", "/api/admin/projects/1/loras", None),
    ("PUT", "/api/admin/projects/1/loras", {"names": []}),
]


@pytest.mark.parametrize(("method", "path", "body"), ENDPOINTS)
def test_general_user_forbidden(
    client: TestClient,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    fake_comfyui: FakeComfyUIClient,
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
    assert fake_comfyui.list_calls == 0


@pytest.mark.parametrize(("method", "path", "body"), ENDPOINTS)
def test_not_logged_in(
    client: TestClient, method: str, path: str, body: dict[str, object] | None
) -> None:
    """ログインしていなければ 401。"""
    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 401


# ---- GET /api/admin/image-models・/api/admin/loras ----


@KINDS
def test_list(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
    kind: Kind,
) -> None:
    """ComfyUI のファイルを名前の順に返す。

    許可しているプロジェクトの数（アーカイブしたものも含む）を付ける。
    """
    kind.set_comfyui(fake_comfyui, ["v1-5.safetensors", "sub/a.safetensors"])
    first = create_project(name="A")
    archived = create_project(name="B", is_archived=True)
    kind.allow(db, first, "v1-5.safetensors")
    kind.allow(db, archived, "v1-5.safetensors")
    # ComfyUI にないものの許可は、一覧に出ない
    kind.allow(db, first, "removed.safetensors")

    response = client.get(kind.list_path)

    assert response.status_code == 200
    assert response.json() == [
        {"name": "sub/a.safetensors", "project_count": 0},
        {"name": "v1-5.safetensors", "project_count": 2},
    ]


def test_list_counts_by_kind(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
) -> None:
    """画像生成モデルと LoRA の許可は、別々に数える（同じ名前のファイルがあっても混ざらない）。"""
    fake_comfyui.checkpoints = ["same.safetensors"]
    fake_comfyui.loras = ["same.safetensors"]
    allow_image_model(db, create_project(), "same.safetensors")

    assert client.get("/api/admin/image-models").json()[0]["project_count"] == 1
    assert client.get("/api/admin/loras").json()[0]["project_count"] == 0


@KINDS
def test_list_comfyui_unavailable(
    client: TestClient, admin: User, fake_comfyui: FakeComfyUIClient, kind: Kind
) -> None:
    """ComfyUI に接続できなければ 503。"""
    fake_comfyui.unavailable = True

    response = client.get(kind.list_path)

    assert response.status_code == 503
    assert response.json() == COMFYUI_UNAVAILABLE


# ---- GET /api/admin/projects/{id}/image-models・loras ----


@KINDS
def test_list_project(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
    kind: Kind,
) -> None:
    """許可しているものを名前の順に返す。ComfyUI は呼ばない。

    アーカイブしたプロジェクトでも使える。
    """
    project = create_project(is_archived=True)
    created_at = datetime(2026, 11, 20, 10, 0, tzinfo=UTC)
    kind.allow(db, project, "v1-5.safetensors", created_at)
    kind.allow(db, project, "a.safetensors", created_at + timedelta(minutes=1))
    kind.allow(db, create_project(name="ほか"), "other.safetensors")

    response = client.get(kind.path(project.id))

    assert response.status_code == 200
    body = response.json()
    assert [item["name"] for item in body] == ["a.safetensors", "v1-5.safetensors"]
    assert parse_datetime(body[1]["created_at"]) == created_at
    assert fake_comfyui.list_calls == 0


@KINDS
def test_list_project_not_found(client: TestClient, admin: User, kind: Kind) -> None:
    """プロジェクトがなければ 404。"""
    response = client.get(kind.path(999))

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


# ---- PUT /api/admin/projects/{id}/image-models・loras ----


@KINDS
def test_update(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
    kind: Kind,
) -> None:
    """送った一覧で置き換える。残した許可の日時は変わらない。updated_at は変えない。"""
    kind.set_comfyui(fake_comfyui, ["v1-5.safetensors", "a.safetensors"])
    project = create_project()
    updated_at = project.updated_at
    kept = kind.allow(db, project, "v1-5.safetensors")
    kind.allow(db, project, "removed.safetensors")

    response = client.put(
        kind.path(project.id),
        json={"names": ["v1-5.safetensors", "a.safetensors", "a.safetensors"]},
    )

    assert response.status_code == 200
    body = response.json()
    assert [item["name"] for item in body] == ["a.safetensors", "v1-5.safetensors"]
    assert parse_datetime(body[1]["created_at"]) == kept.created_at
    assert _allowed_names(db, kind, project) == ["a.safetensors", "v1-5.safetensors"]
    db.refresh(project)
    assert project.updated_at == updated_at


def test_update_does_not_touch_other_kind(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
) -> None:
    """画像生成モデルの設定は、LoRA の許可を変えない（逆も同じ）。"""
    project = create_project()
    allow_lora(db, project, "lcm.safetensors")
    allow_image_model(db, project, "v1-5.safetensors")

    response = client.put(IMAGE_MODEL.path(project.id), json={"names": []})

    assert response.status_code == 200
    assert _allowed_names(db, LORA, project) == ["lcm.safetensors"]

    response = client.put(LORA.path(project.id), json={"names": []})

    assert response.status_code == 200
    assert _allowed_names(db, IMAGE_MODEL, project) == []
    assert _allowed_names(db, LORA, project) == []


@KINDS
def test_update_not_in_comfyui(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
    kind: Kind,
) -> None:
    """ComfyUI にないものを新しく許可しようとしたら 400。許可は変えない。"""
    kind.set_comfyui(fake_comfyui, ["v1-5.safetensors"])
    project = create_project()

    response = client.put(
        kind.path(project.id),
        json={"names": ["v1-5.safetensors", "x.safetensors", "a.safetensors"]},
    )

    assert response.status_code == 400
    assert response.json() == {"detail": kind.not_in_comfyui + "a.safetensors、x.safetensors"}
    assert _allowed_names(db, kind, project) == []


def test_update_not_in_comfyui_other_kind(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
) -> None:
    """LoRA のファイルを画像生成モデルとして許可しようとしたら 400（別の一覧で確かめる）。"""
    fake_comfyui.loras = ["lcm.safetensors"]
    project = create_project()

    response = client.put(IMAGE_MODEL.path(project.id), json={"names": ["lcm.safetensors"]})

    assert response.status_code == 400
    assert response.json() == {"detail": "ComfyUI にないモデルは許可できません：lcm.safetensors"}


@KINDS
def test_update_keep_without_comfyui(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
    kind: Kind,
) -> None:
    """許可を外す・残すだけなら ComfyUI を呼ばない（ComfyUI から消えたものの許可も残せる）。"""
    fake_comfyui.unavailable = True
    project = create_project()
    kind.allow(db, project, "removed.safetensors")
    kind.allow(db, project, "v1-5.safetensors")

    response = client.put(kind.path(project.id), json={"names": ["removed.safetensors"]})

    assert response.status_code == 200
    assert [item["name"] for item in response.json()] == ["removed.safetensors"]
    assert fake_comfyui.list_calls == 0


@KINDS
def test_update_archived_project(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
    kind: Kind,
) -> None:
    """アーカイブしたプロジェクトでも、許可を設定できる（LLM の許可と同じ）。"""
    kind.set_comfyui(fake_comfyui, ["v1-5.safetensors"])
    project = create_project(is_archived=True)

    response = client.put(kind.path(project.id), json={"names": ["v1-5.safetensors"]})

    assert response.status_code == 200
    assert _allowed_names(db, kind, project) == ["v1-5.safetensors"]


@KINDS
def test_update_clear(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
    kind: Kind,
) -> None:
    """空の配列なら、すべての許可を外す。"""
    project = create_project()
    kind.allow(db, project, "v1-5.safetensors")

    response = client.put(kind.path(project.id), json={"names": []})

    assert response.status_code == 200
    assert response.json() == []
    assert _allowed_names(db, kind, project) == []


@KINDS
def test_update_comfyui_unavailable(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
    kind: Kind,
) -> None:
    """新しく許可するものがあり、ComfyUI に接続できなければ 503。"""
    fake_comfyui.unavailable = True
    project = create_project()

    response = client.put(kind.path(project.id), json={"names": ["v1-5.safetensors"]})

    assert response.status_code == 503
    assert response.json() == COMFYUI_UNAVAILABLE
    assert _allowed_names(db, kind, project) == []


@KINDS
def test_update_not_found(
    client: TestClient, admin: User, fake_comfyui: FakeComfyUIClient, kind: Kind
) -> None:
    """プロジェクトがなければ 404。"""
    response = client.put(kind.path(999), json={"names": []})

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


@KINDS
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
def test_update_invalid(
    client: TestClient,
    admin: User,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
    kind: Kind,
    names: list[str] | None,
) -> None:
    """名前が 1〜200 文字でない・NUL 文字・51件以上・null は 422。"""
    project = create_project()

    response = client.put(kind.path(project.id), json={"names": names})

    assert response.status_code == 422


@KINDS
def test_update_max(
    client: TestClient,
    admin: User,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
    kind: Kind,
) -> None:
    """名前は 200 文字、件数は 50 件まで許可できる。"""
    names = ["a" * 200] + [f"m{i:02d}" for i in range(49)]
    kind.set_comfyui(fake_comfyui, names)
    project = create_project()

    response = client.put(kind.path(project.id), json={"names": names})

    assert response.status_code == 200
    assert len(response.json()) == 50


@KINDS
def test_update_keep_missing_and_add(
    client: TestClient,
    admin: User,
    db: Session,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
    kind: Kind,
) -> None:
    """ComfyUI から消えたものの許可を残したまま、ComfyUI にある別のものを新しく許可できる。"""
    kind.set_comfyui(fake_comfyui, ["v1-5.safetensors"])
    project = create_project()
    kind.allow(db, project, "removed.safetensors")

    response = client.put(
        kind.path(project.id), json={"names": ["removed.safetensors", "v1-5.safetensors"]}
    )

    assert response.status_code == 200
    assert [item["name"] for item in response.json()] == [
        "removed.safetensors",
        "v1-5.safetensors",
    ]
    assert fake_comfyui.list_calls == 1


@KINDS
def test_replace_allowed_concurrent_change(
    db: Session, create_project: ProjectFactory, kind: Kind
) -> None:
    """確かめたあとにほかの設定で許可が外され、確かめていないものを追加することになったら、

    ConcurrentChangeError にして何も変えない（API は 409）。
    """
    project = create_project()
    kind.allow(db, project, "a.safetensors")

    # 呼び出し側は removed を「残す」と判断して ComfyUI で確かめなかったが、今は許可していない
    with pytest.raises(image_models_service.ConcurrentChangeError):
        image_models_service.replace_allowed(
            db,
            AuditActor(user_id=1, login_id="admin"),
            kind.table,
            project.id,
            ["removed.safetensors", "v1-5.safetensors"],
            {"v1-5.safetensors"},
        )

    assert _allowed_names(db, kind, project) == ["a.safetensors"]


# ---- 効果音のモデル（27_api_sound.md の「2.」） ----


@pytest.fixture
def sound_model(monkeypatch: pytest.MonkeyPatch) -> str:
    """効果音のモデルのファイル名（SOUND_MODEL）を決める。"""
    name = "stable-audio-open-1.0.safetensors"
    monkeypatch.setattr(get_settings(), "sound_model", name)
    return name


def test_list_image_models_excludes_sound_model(
    client: TestClient, admin: User, fake_comfyui: FakeComfyUIClient, sound_model: str
) -> None:
    """効果音のモデルは checkpoints にあっても、画像生成モデルの一覧に出さない。"""
    fake_comfyui.checkpoints = ["v1-5.safetensors", sound_model]

    response = client.get("/api/admin/image-models")

    assert response.status_code == 200
    assert [item["name"] for item in response.json()] == ["v1-5.safetensors"]


def test_allow_sound_model_as_image_model(
    client: TestClient,
    db: Session,
    admin: User,
    create_project: ProjectFactory,
    fake_comfyui: FakeComfyUIClient,
    sound_model: str,
) -> None:
    """効果音のモデルは、画像生成モデルとして許可できない（ComfyUI にないものと同じ 400）。"""
    project = create_project(image=True)
    fake_comfyui.checkpoints = ["v1-5.safetensors", sound_model]

    response = client.put(
        f"/api/admin/projects/{project.id}/image-models",
        json={"names": [sound_model]},
    )

    assert response.status_code == 400
    assert response.json() == {"detail": f"ComfyUI にないモデルは許可できません：{sound_model}"}
    assert db.scalars(select(ProjectImageModel)).all() == []
