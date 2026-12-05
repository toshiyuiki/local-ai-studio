"""効果音の API（/api/projects/{project_id}/sound-generations...）のテスト。
27_api_sound.md の「5.」「7.」「9.」。
"""

from datetime import UTC, datetime

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, Project, SoundGeneration, User
from tests.conftest import (
    CHAT_DISABLED,
    JSON_HEADERS,
    PROJECT_NOT_FOUND,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    login_as,
    make_generation,
    make_sound_generation,
    parse_datetime,
)
from tests.fake_comfyui import FAKE_FLAC_SIGNATURE, FakeComfyUIClient

GENERATION_NOT_FOUND = {"detail": "生成が見つかりません"}
AUDIO_NOT_FOUND = {"detail": "音が見つかりません"}
FEATURE_DISABLED = CHAT_DISABLED
FLAC = FAKE_FLAC_SIGNATURE + b"sound-0"


@pytest.fixture
def member(create_user: UserFactory) -> User:
    """効果音を使うユーザー（login_id は yamada）。"""
    return create_user()


@pytest.fixture
def other(create_user: UserFactory) -> User:
    """同じプロジェクトのほかのユーザー。"""
    return create_user(login_id="suzuki", display_name="鈴木")


@pytest.fixture
def project(
    create_project: ProjectFactory, add_member: MemberFactory, member: User, other: User
) -> Project:
    """効果音が有効で、member と other が参加したプロジェクト。"""
    project = create_project(sound=True)
    add_member(project, member)
    add_member(project, other)
    return project


@pytest.fixture
def logged_in(client: TestClient, member: User) -> TestClient:
    """member でログインした client。"""
    login_as(client, member.login_id)
    return client


def base_url(project: Project | int) -> str:
    project_id = project if isinstance(project, int) else project.id
    return f"/api/projects/{project_id}/sound-generations"


def _body(**overrides: object) -> dict[str, object]:
    body: dict[str, object] = {
        "prompt": "three knocks on a wooden door",
        "negative_prompt": "noise",
        "seconds": 3,
        "steps": 25,
        "seed": None,
    }
    body.update(overrides)
    return body


def _audit_actions(db: Session) -> list[tuple[str, str | None, int | None, object]]:
    db.expire_all()
    rows = db.scalars(select(AuditLog).order_by(AuditLog.id)).all()
    return [(row.action, row.target_type, row.target_id, row.detail) for row in rows]


# ---- 共通の確認 ----


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "", None),
        ("POST", "", _body()),
        ("GET", "/{gid}", None),
        ("POST", "/{gid}/cancel", {}),
        ("DELETE", "/{gid}", None),
        ("GET", "/{gid}/audio", None),
    ],
    ids=["list", "create", "get", "cancel", "delete", "audio"],
)
class TestCommonChecks:
    """すべての効果音の API で、共通の確認を同じ順で行う。"""

    def _call(
        self,
        client: TestClient,
        method: str,
        path: str,
        body: dict[str, object] | None,
        project_id: int,
        generation_id: int,
    ) -> httpx2.Response:
        url = base_url(project_id) + path.format(gid=generation_id)
        return client.request(method, url, json=body, headers=JSON_HEADERS)

    def test_not_logged_in(
        self,
        client: TestClient,
        db: Session,
        project: Project,
        member: User,
        method: str,
        path: str,
        body: dict[str, object] | None,
    ) -> None:
        generation = make_sound_generation(db, project, member, status="completed", audio=FLAC)

        response = self._call(client, method, path, body, project.id, generation.id)

        assert response.status_code == 401

    def test_not_member(
        self,
        client: TestClient,
        db: Session,
        create_user: UserFactory,
        project: Project,
        member: User,
        method: str,
        path: str,
        body: dict[str, object] | None,
    ) -> None:
        """参加していないプロジェクトは 404（管理者も同じ）。"""
        generation = make_sound_generation(db, project, member, status="completed", audio=FLAC)
        create_user(login_id="admin", role="admin")
        login_as(client, "admin")

        response = self._call(client, method, path, body, project.id, generation.id)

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
        body: dict[str, object] | None,
    ) -> None:
        generation = make_sound_generation(db, project, member, status="completed", audio=FLAC)
        project.is_archived = True
        db.commit()

        response = self._call(logged_in, method, path, body, project.id, generation.id)

        assert response.status_code == 404
        assert response.json() == PROJECT_NOT_FOUND

    def test_sound_disabled(
        self,
        logged_in: TestClient,
        db: Session,
        project: Project,
        member: User,
        method: str,
        path: str,
        body: dict[str, object] | None,
    ) -> None:
        """効果音が無効なら 403（過去の生成も見られない）。"""
        generation = make_sound_generation(db, project, member, status="completed", audio=FLAC)
        project.sound_enabled = False
        db.commit()

        response = self._call(logged_in, method, path, body, project.id, generation.id)

        assert response.status_code == 403
        assert response.json() == FEATURE_DISABLED


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "", None),
        ("POST", "/cancel", {}),
        ("DELETE", "", None),
        ("GET", "/audio", None),
    ],
    ids=["get", "cancel", "delete", "audio"],
)
class TestGenerationChecks:
    """生成の ID があるパスで、生成がこのプロジェクトの自分の削除していない生成かを確かめる。"""

    def _call(
        self,
        client: TestClient,
        method: str,
        path: str,
        body: dict[str, object] | None,
        project_id: int,
        generation_id: int,
    ) -> httpx2.Response:
        url = f"{base_url(project_id)}/{generation_id}{path}"
        return client.request(method, url, json=body, headers=JSON_HEADERS)

    def test_other_users_generation(
        self,
        logged_in: TestClient,
        db: Session,
        project: Project,
        other: User,
        method: str,
        path: str,
        body: dict[str, object] | None,
    ) -> None:
        """ほかのユーザーの生成は 404。"""
        generation = make_sound_generation(db, project, other, status="completed", audio=FLAC)

        response = self._call(logged_in, method, path, body, project.id, generation.id)

        assert response.status_code == 404
        assert response.json() == GENERATION_NOT_FOUND

    def test_deleted_generation(
        self,
        logged_in: TestClient,
        db: Session,
        project: Project,
        member: User,
        method: str,
        path: str,
        body: dict[str, object] | None,
    ) -> None:
        """削除した生成は 404。"""
        generation = make_sound_generation(
            db, project, member, status="completed", audio=FLAC, deleted=True
        )

        response = self._call(logged_in, method, path, body, project.id, generation.id)

        assert response.status_code == 404
        assert response.json() == GENERATION_NOT_FOUND

    def test_other_projects_generation(
        self,
        logged_in: TestClient,
        db: Session,
        create_project: ProjectFactory,
        add_member: MemberFactory,
        project: Project,
        member: User,
        method: str,
        path: str,
        body: dict[str, object] | None,
    ) -> None:
        """ほかのプロジェクトの自分の生成は 404。"""
        another = create_project(name="別のプロジェクト", sound=True)
        add_member(another, member)
        generation = make_sound_generation(db, another, member, status="completed", audio=FLAC)

        response = self._call(logged_in, method, path, body, project.id, generation.id)

        assert response.status_code == 404
        assert response.json() == GENERATION_NOT_FOUND

    def test_not_exists(
        self,
        logged_in: TestClient,
        project: Project,
        method: str,
        path: str,
        body: dict[str, object] | None,
    ) -> None:
        response = self._call(logged_in, method, path, body, project.id, 999)

        assert response.status_code == 404
        assert response.json() == GENERATION_NOT_FOUND

    @pytest.mark.parametrize("bad_id", [0, 2**63])
    def test_id_out_of_range(
        self,
        logged_in: TestClient,
        project: Project,
        method: str,
        path: str,
        body: dict[str, object] | None,
        bad_id: int,
    ) -> None:
        """生成の ID が 1〜bigint の最大値の外なら 422。"""
        response = self._call(logged_in, method, path, body, project.id, bad_id)

        assert response.status_code == 422


# ---- 作成 ----


def test_create(logged_in: TestClient, db: Session, project: Project, member: User) -> None:
    """生成を queued で作り、201 で生成の情報を返す。操作ログに長さとステップ数を記録する。"""
    body = _body(seconds=10, steps=50, seed=12345)

    response = logged_in.post(base_url(project), json=body)

    assert response.status_code == 201, response.text
    data = response.json()
    assert data == {
        "id": data["id"],
        "status": "queued",
        "queue_position": 0,
        "prompt": body["prompt"],
        "negative_prompt": body["negative_prompt"],
        "seconds": 10,
        "steps": 50,
        "seed": 12345,
        "audio_size": None,
        "error_message": None,
        "created_at": data["created_at"],
        "started_at": None,
        "finished_at": None,
    }
    parse_datetime(data["created_at"])
    row = db.get(SoundGeneration, data["id"])
    assert row is not None
    assert row.project_id == project.id
    assert row.user_id == member.id
    assert row.comfyui_prompt_id is None
    assert row.audio is None
    assert row.deleted_at is None
    # 説明（プロンプト）は入れない
    assert _audit_actions(db)[-1] == (
        "sound.generation.create",
        "sound_generation",
        data["id"],
        {"seconds": 10, "steps": 50},
    )


def test_create_defaults(logged_in: TestClient, db: Session, project: Project) -> None:
    """negative_prompt・steps・seed は省略できる。steps は 25、seed は backend が決める。"""
    body = _body()
    del body["negative_prompt"], body["steps"], body["seed"]

    response = logged_in.post(base_url(project), json=body)

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["negative_prompt"] == ""
    assert data["steps"] == 25
    assert isinstance(data["seed"], int)
    assert 0 <= data["seed"] <= 4294967295
    row = db.get(SoundGeneration, data["id"])
    assert row is not None
    assert row.seed == data["seed"]


def test_create_null_seed_is_random(logged_in: TestClient, project: Project) -> None:
    """seed が null でも backend が決める（毎回同じ値にはならない）。"""
    seeds = set()
    for _ in range(3):
        response = logged_in.post(base_url(project), json=_body(seed=None))
        assert response.status_code == 201
        seeds.add(response.json()["seed"])
        # 3 件の上限に当たらないよう、取り消しておく
        logged_in.post(f"{base_url(project)}/{response.json()['id']}/cancel", json={})
    assert len(seeds) > 1


@pytest.mark.parametrize(
    "overrides",
    [
        {"prompt": ""},
        {"prompt": "   \n"},
        {"prompt": "a" * 501},
        {"prompt": "a\x00b"},
        {"prompt": None},
        {"negative_prompt": "a" * 501},
        {"negative_prompt": "a\x00b"},
        {"seconds": 0},
        {"seconds": 11},
        {"seconds": 0.05},
        {"seconds": 10.1},
        {"seconds": 2.55},
        {"seconds": 0.25},
        {"seconds": "abc"},
        {"seconds": None},
        {"steps": 9},
        {"steps": 51},
        {"steps": 25.5},
        {"seed": -1},
        {"seed": 4294967296},
    ],
)
def test_create_validation(
    logged_in: TestClient, db: Session, project: Project, overrides: dict[str, object]
) -> None:
    """入力の決まりに合わなければ 422。"""
    response = logged_in.post(base_url(project), json=_body(**overrides))

    assert response.status_code == 422, response.text
    assert db.scalars(select(SoundGeneration)).all() == []


def test_create_seconds_required(logged_in: TestClient, project: Project) -> None:
    """seconds は省略できない（422）。"""
    body = _body()
    del body["seconds"]

    assert logged_in.post(base_url(project), json=body).status_code == 422


@pytest.mark.parametrize(
    "overrides",
    [
        {"prompt": "a" * 500, "negative_prompt": "b" * 500},
        {"prompt": "ドアをノックする音"},
        {"seconds": 1, "steps": 10, "seed": 0},
        {"seconds": 0.1},
        {"seconds": 0.3},
        {"seconds": 2.5},
        {"seconds": 10, "steps": 50, "seed": 4294967295},
    ],
)
def test_create_boundaries(
    logged_in: TestClient, project: Project, overrides: dict[str, object]
) -> None:
    """境界の値は受け付ける。日本語の説明も受け付ける（言語は確かめない）。"""
    response = logged_in.post(base_url(project), json=_body(**overrides))

    assert response.status_code == 201, response.text


def test_create_limit(
    logged_in: TestClient,
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    project: Project,
    member: User,
    other: User,
) -> None:
    """自分の queued・running の効果音の生成が、すべてのプロジェクトを通して 3 件あれば 409。"""
    another = create_project(name="別のプロジェクト", sound=True)
    add_member(another, member)
    make_sound_generation(db, project, member, status="queued")
    make_sound_generation(db, project, member, status="running")
    make_sound_generation(db, another, member, status="queued")
    # 終わった生成・ほかのユーザーの生成は数えない
    for status in ("completed", "error", "canceled"):
        make_sound_generation(db, project, member, status=status)
    make_sound_generation(db, project, other, status="queued")

    response = logged_in.post(base_url(project), json=_body())

    assert response.status_code == 409
    assert response.json() == {"detail": "生成の待ちは 3 件までです。終わるまで待ってください"}
    assert len(db.scalars(select(SoundGeneration)).all()) == 7


def test_create_limit_separate_from_images(
    logged_in: TestClient,
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    member: User,
) -> None:
    """画像生成の待ちは数えない（画像生成の 3 件とは別）。"""
    project = create_project(name="両方", image=True, sound=True)
    add_member(project, member)
    for _ in range(3):
        make_generation(db, project, member, status="queued")
    make_sound_generation(db, project, member, status="queued")
    make_sound_generation(db, project, member, status="running")

    response = logged_in.post(base_url(project), json=_body())

    assert response.status_code == 201


def test_create_422_before_409(
    logged_in: TestClient, db: Session, project: Project, member: User
) -> None:
    """入力の誤りと 3 件の上限が両方なら 422。"""
    for _ in range(3):
        make_sound_generation(db, project, member, status="queued")

    assert logged_in.post(base_url(project), json=_body(seconds=11)).status_code == 422


# ---- 待ちの順番・一覧・取得 ----


def test_queue_position(
    logged_in: TestClient,
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    project: Project,
    member: User,
    other: User,
) -> None:
    """queue_position は、自分より先にある queued・running の効果音の生成の数。

    ほかのユーザーの分も数え、画像生成の待ちは数えない。queued 以外は null。
    """
    image_project = create_project(name="画像", image=True)
    add_member(image_project, member)
    make_generation(db, image_project, member, status="queued")
    make_sound_generation(db, project, other, status="completed")
    make_sound_generation(db, project, other, status="running")
    first = make_sound_generation(db, project, member, status="queued")
    make_sound_generation(db, project, member, status="canceled")
    make_sound_generation(db, project, other, status="queued")
    second = make_sound_generation(db, project, member, status="queued")

    by_id = {g["id"]: g for g in logged_in.get(base_url(project)).json()}

    assert by_id[first.id]["queue_position"] == 1
    assert by_id[second.id]["queue_position"] == 3
    assert all(g["queue_position"] is None for g in by_id.values() if g["status"] != "queued")
    detail = logged_in.get(f"{base_url(project)}/{second.id}").json()
    assert detail["queue_position"] == 3


def test_list(
    logged_in: TestClient,
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    project: Project,
    member: User,
    other: User,
) -> None:
    """自分の生成だけを新しい順に返す（削除した生成・ほかのプロジェクトの生成は含めない）。"""
    another = create_project(name="別のプロジェクト", sound=True)
    add_member(another, member)
    old = make_sound_generation(db, project, member, status="completed", audio=FLAC)
    make_sound_generation(db, project, member, status="completed", deleted=True)
    make_sound_generation(db, project, other, status="completed")
    make_sound_generation(db, another, member, status="completed")
    failed = make_sound_generation(db, project, member, status="error", error_message="失敗")
    new = make_sound_generation(db, project, member, status="queued")

    response = logged_in.get(base_url(project))

    assert response.status_code == 200
    data = response.json()
    assert [g["id"] for g in data] == [new.id, failed.id, old.id]
    assert data[1]["error_message"] == "失敗"
    assert data[1]["audio_size"] is None
    assert data[2]["audio_size"] == len(FLAC)
    assert "audio" not in data[2]


def test_list_empty(logged_in: TestClient, project: Project) -> None:
    assert logged_in.get(base_url(project)).json() == []


def test_get(logged_in: TestClient, db: Session, project: Project, member: User) -> None:
    """生成の情報。completed なら audio_size を返す。"""
    generation = make_sound_generation(db, project, member, status="completed", audio=FLAC)

    response = logged_in.get(f"{base_url(project)}/{generation.id}")

    assert response.status_code == 200
    data = response.json()
    assert data["id"] == generation.id
    assert data["status"] == "completed"
    assert data["queue_position"] is None
    assert data["prompt"] == "three knocks on a wooden door"
    assert data["seconds"] == 3
    assert data["audio_size"] == len(FLAC)
    assert data["started_at"] is not None
    assert data["finished_at"] is not None


# ---- 取り消し ----


def test_cancel_queued(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    fake_comfyui: FakeComfyUIClient,
) -> None:
    """queued の生成は canceled にし、finished_at を入れる（ComfyUI は呼ばない）。

    操作ログを記録する。
    """
    generation = make_sound_generation(db, project, member)

    response = logged_in.post(f"{base_url(project)}/{generation.id}/cancel", json={})

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["status"] == "canceled"
    assert data["queue_position"] is None
    assert data["started_at"] is None
    assert data["finished_at"] is not None
    db.expire_all()
    row = db.get(SoundGeneration, generation.id)
    assert row is not None
    assert row.status == "canceled"
    assert fake_comfyui.canceled == []
    assert _audit_actions(db)[-1] == (
        "sound.generation.cancel",
        "sound_generation",
        generation.id,
        {},
    )


def test_cancel_running(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    fake_comfyui: FakeComfyUIClient,
) -> None:
    """running の生成は canceled にし、ComfyUI に取り消しを送る。"""
    generation = make_sound_generation(
        db, project, member, status="running", comfyui_prompt_id="p-1"
    )

    response = logged_in.post(f"{base_url(project)}/{generation.id}/cancel", json={})

    assert response.status_code == 200
    assert response.json()["status"] == "canceled"
    assert fake_comfyui.canceled == ["p-1"]


def test_cancel_running_before_prompt_sent(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    fake_comfyui: FakeComfyUIClient,
) -> None:
    """running でも、まだ ComfyUI に送っていなければ（prompt_id がない）取り消しは送らない。"""
    generation = make_sound_generation(db, project, member, status="running")

    response = logged_in.post(f"{base_url(project)}/{generation.id}/cancel", json={})

    assert response.status_code == 200
    assert fake_comfyui.canceled == []


def test_cancel_running_comfyui_unavailable(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    fake_comfyui: FakeComfyUIClient,
) -> None:
    """ComfyUI に接続できなくても、取り消しは成功にする。"""
    generation = make_sound_generation(
        db, project, member, status="running", comfyui_prompt_id="p-1"
    )
    fake_comfyui.unavailable = True

    response = logged_in.post(f"{base_url(project)}/{generation.id}/cancel", json={})

    assert response.status_code == 200
    assert response.json()["status"] == "canceled"
    assert fake_comfyui.canceled == ["p-1"]


@pytest.mark.parametrize("status", ["completed", "error", "canceled"])
def test_cancel_finished(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    fake_comfyui: FakeComfyUIClient,
    status: str,
) -> None:
    """待ち・生成中でない生成は 409。"""
    generation = make_sound_generation(db, project, member, status=status, comfyui_prompt_id="p-1")

    response = logged_in.post(f"{base_url(project)}/{generation.id}/cancel", json={})

    assert response.status_code == 409
    assert response.json() == {"detail": "待ち・生成中の生成だけ取り消せます"}
    db.expire_all()
    row = db.get(SoundGeneration, generation.id)
    assert row is not None
    assert row.status == status
    assert fake_comfyui.canceled == []


# ---- 削除 ----


@pytest.mark.parametrize("status", ["completed", "error", "canceled"])
def test_delete(
    logged_in: TestClient, db: Session, project: Project, member: User, status: str
) -> None:
    """削除した日時を入れるだけで、行と音は残す。以降は 404。操作ログを記録する。"""
    audio = FLAC if status == "completed" else None
    generation = make_sound_generation(db, project, member, status=status, audio=audio)

    response = logged_in.delete(f"{base_url(project)}/{generation.id}", headers=JSON_HEADERS)

    assert response.status_code == 204
    assert response.content == b""
    db.expire_all()
    row = db.get(SoundGeneration, generation.id)
    assert row is not None
    assert row.deleted_at is not None
    assert row.audio == audio
    assert logged_in.get(f"{base_url(project)}/{generation.id}").status_code == 404
    assert logged_in.get(base_url(project)).json() == []
    assert _audit_actions(db)[-1] == (
        "sound.generation.delete",
        "sound_generation",
        generation.id,
        {},
    )


@pytest.mark.parametrize("status", ["queued", "running"])
def test_delete_active(
    logged_in: TestClient, db: Session, project: Project, member: User, status: str
) -> None:
    """待ち・生成中の生成は削除できない（409）。"""
    generation = make_sound_generation(db, project, member, status=status)

    response = logged_in.delete(f"{base_url(project)}/{generation.id}", headers=JSON_HEADERS)

    assert response.status_code == 409
    assert response.json() == {"detail": "生成中は削除できません。取り消してから削除してください"}
    db.expire_all()
    row = db.get(SoundGeneration, generation.id)
    assert row is not None
    assert row.deleted_at is None


# ---- 音の取得 ----


def test_get_audio(logged_in: TestClient, db: Session, project: Project, member: User) -> None:
    """FLAC のバイト列を audio/flac で返す。ブラウザに1日持たせる。

    Content-Disposition は付けない（ファイル名は画面が付ける）。
    """
    generation = make_sound_generation(db, project, member, status="completed", audio=FLAC)

    response = logged_in.get(f"{base_url(project)}/{generation.id}/audio")

    assert response.status_code == 200
    assert response.headers["content-type"] == "audio/flac"
    assert response.headers["cache-control"] == "private, max-age=86400"
    assert "content-disposition" not in response.headers
    assert response.content == FLAC


@pytest.mark.parametrize("status", ["queued", "running", "error", "canceled"])
def test_get_audio_not_completed(
    logged_in: TestClient, db: Session, project: Project, member: User, status: str
) -> None:
    """完了していない生成の音は 404（音が見つかりません）。"""
    generation = make_sound_generation(db, project, member, status=status)

    response = logged_in.get(f"{base_url(project)}/{generation.id}/audio")

    assert response.status_code == 404
    assert response.json() == AUDIO_NOT_FOUND


# ---- API ドキュメント（frontend の型の名前） ----


def test_openapi(client: TestClient) -> None:
    """型の名前（27_api_sound.md の「8.」）と、音の取得の audio/flac を載せる。"""
    spec = client.get("/api/openapi.json").json()
    schemas = spec["components"]["schemas"]
    for name in ("SoundGeneration", "SoundGenerationCreateRequest", "SoundGenerationCancelRequest"):
        assert name in schemas
    assert schemas["SoundGeneration"]["properties"]["status"]["enum"] == [
        "queued",
        "running",
        "completed",
        "error",
        "canceled",
    ]
    paths = spec["paths"]
    audio_get = paths["/api/projects/{project_id}/sound-generations/{generation_id}/audio"]["get"]
    assert "audio/flac" in audio_get["responses"]["200"]["content"]
    create = paths["/api/projects/{project_id}/sound-generations"]["post"]
    assert create["responses"]["201"]["content"]["application/json"]["schema"] == {
        "$ref": "#/components/schemas/SoundGeneration"
    }
    assert "sound" in schemas["ProjectFeatures"]["properties"]


def test_created_at_is_recent(logged_in: TestClient, project: Project) -> None:
    """created_at は作った日時。"""
    before = datetime.now(UTC)
    response = logged_in.post(base_url(project), json=_body())
    created_at = parse_datetime(response.json()["created_at"])
    assert before <= created_at <= datetime.now(UTC)


@pytest.mark.parametrize(("sent", "saved"), [(0.3, 0.3), (0.1, 0.1), (3, 3.0), (9.9, 9.9)])
def test_create_seconds_tenths(
    logged_in: TestClient, db: Session, project: Project, sent: float, saved: float
) -> None:
    """長さは小数第 1 位までの数で保存し、そのままの値で返す。

    0.1 秒刻み（27_api_sound.md の「5.」）。
    """
    response = logged_in.post(base_url(project), json=_body(seconds=sent))

    assert response.status_code == 201, response.text
    assert response.json()["seconds"] == saved
    generation = db.scalars(select(SoundGeneration)).one()
    db.refresh(generation)
    assert generation.seconds == saved
