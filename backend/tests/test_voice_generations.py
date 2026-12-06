"""ボイスの API（/api/projects/{project_id}/voices・voice-generations...）のテスト。
28_api_voice.md の「5.」「7.」「9.」。
"""

from datetime import UTC, datetime

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, Project, User, VoiceGeneration
from app.services.voice_client import VoiceEntry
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
    make_voice_generation,
    parse_datetime,
)
from tests.fake_voice import FAKE_VOICE_FLAC, FakeVoiceClient

GENERATION_NOT_FOUND = {"detail": "生成が見つかりません"}
AUDIO_NOT_FOUND = {"detail": "音が見つかりません"}
UNAVAILABLE = {"detail": "ボイスのサービスに接続できません"}
FEATURE_DISABLED = CHAT_DISABLED
FLAC = FAKE_VOICE_FLAC
TEXT = "本日の会議は午後三時からです。"


@pytest.fixture(autouse=True)
def fake(fake_voice: FakeVoiceClient) -> FakeVoiceClient:
    """どのテストでも voice を偽物に差し替える。"""
    return fake_voice


@pytest.fixture
def member(create_user: UserFactory) -> User:
    """ボイスを使うユーザー（login_id は yamada）。"""
    return create_user()


@pytest.fixture
def other(create_user: UserFactory) -> User:
    """同じプロジェクトのほかのユーザー。"""
    return create_user(login_id="suzuki", display_name="鈴木")


@pytest.fixture
def project(
    create_project: ProjectFactory, add_member: MemberFactory, member: User, other: User
) -> Project:
    """ボイスが有効で、member と other が参加したプロジェクト。"""
    project = create_project(voice=True)
    add_member(project, member)
    add_member(project, other)
    return project


@pytest.fixture
def logged_in(client: TestClient, member: User) -> TestClient:
    """member でログインした client。"""
    login_as(client, member.login_id)
    return client


def project_url(project: Project | int) -> str:
    project_id = project if isinstance(project, int) else project.id
    return f"/api/projects/{project_id}"


def base_url(project: Project | int) -> str:
    return f"{project_url(project)}/voice-generations"


def voices_url(project: Project | int) -> str:
    return f"{project_url(project)}/voices"


def _body(**overrides: object) -> dict[str, object]:
    body: dict[str, object] = {
        "text": TEXT,
        "voice": "jvnv-F1-jp",
        "style": "Happy",
        "speed": 1.0,
        "style_weight": 1.0,
        "pitch": 1.0,
    }
    body.update(overrides)
    return body


def _audit_actions(db: Session) -> list[tuple[str, str | None, int | None, object]]:
    db.expire_all()
    rows = db.scalars(select(AuditLog).order_by(AuditLog.id)).all()
    return [(row.action, row.target_type, row.target_id, row.detail) for row in rows]


def _count(db: Session) -> int:
    db.expire_all()
    return len(db.scalars(select(VoiceGeneration)).all())


# ---- 共通の確認 ----


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "/voices", None),
        ("GET", "/voice-generations", None),
        ("POST", "/voice-generations", _body()),
        ("GET", "/voice-generations/{gid}", None),
        ("POST", "/voice-generations/{gid}/cancel", {}),
        ("DELETE", "/voice-generations/{gid}", None),
        ("GET", "/voice-generations/{gid}/audio", None),
    ],
    ids=["voices", "list", "create", "get", "cancel", "delete", "audio"],
)
class TestCommonChecks:
    """すべてのボイスの API で、共通の確認を同じ順で行う。"""

    def _call(
        self,
        client: TestClient,
        method: str,
        path: str,
        body: dict[str, object] | None,
        project_id: int,
        generation_id: int,
    ) -> httpx2.Response:
        url = project_url(project_id) + path.format(gid=generation_id)
        return client.request(method, url, json=body, headers=JSON_HEADERS)

    def test_not_logged_in(
        self,
        client: TestClient,
        db: Session,
        project: Project,
        member: User,
        fake: FakeVoiceClient,
        method: str,
        path: str,
        body: dict[str, object] | None,
    ) -> None:
        generation = make_voice_generation(db, project, member, status="completed", audio=FLAC)

        response = self._call(client, method, path, body, project.id, generation.id)

        assert response.status_code == 401
        assert fake.list_calls == 0

    def test_not_member(
        self,
        client: TestClient,
        db: Session,
        create_user: UserFactory,
        project: Project,
        member: User,
        fake: FakeVoiceClient,
        method: str,
        path: str,
        body: dict[str, object] | None,
    ) -> None:
        """参加していないプロジェクトは 404（管理者も同じ）。"""
        generation = make_voice_generation(db, project, member, status="completed", audio=FLAC)
        create_user(login_id="admin", role="admin")
        login_as(client, "admin")

        response = self._call(client, method, path, body, project.id, generation.id)

        assert response.status_code == 404
        assert response.json() == PROJECT_NOT_FOUND
        assert fake.list_calls == 0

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
        generation = make_voice_generation(db, project, member, status="completed", audio=FLAC)
        project.is_archived = True
        db.commit()

        response = self._call(logged_in, method, path, body, project.id, generation.id)

        assert response.status_code == 404
        assert response.json() == PROJECT_NOT_FOUND

    def test_voice_disabled(
        self,
        logged_in: TestClient,
        db: Session,
        project: Project,
        member: User,
        fake: FakeVoiceClient,
        method: str,
        path: str,
        body: dict[str, object] | None,
    ) -> None:
        """ボイスが無効なら 403（過去の生成も見られない。voice にも問い合わせない）。"""
        generation = make_voice_generation(db, project, member, status="completed", audio=FLAC)
        project.voice_enabled = False
        db.commit()

        response = self._call(logged_in, method, path, body, project.id, generation.id)

        assert response.status_code == 403
        assert response.json() == FEATURE_DISABLED
        assert fake.list_calls == 0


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
        generation = make_voice_generation(db, project, other, status="completed", audio=FLAC)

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
        generation = make_voice_generation(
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
        another = create_project(name="別のプロジェクト", voice=True)
        add_member(another, member)
        generation = make_voice_generation(db, another, member, status="completed", audio=FLAC)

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


# ---- 声の一覧 ----


def test_list_voices(logged_in: TestClient, project: Project, fake: FakeVoiceClient) -> None:
    """voice の声の一覧をそのまま返す。"""
    fake.voices.append(VoiceEntry(name="my-voice", styles=[]))

    response = logged_in.get(voices_url(project))

    assert response.status_code == 200
    assert response.json() == [
        {"name": "jvnv-F1-jp", "styles": ["Neutral", "Angry", "Happy", "Sad"]},
        {"name": "jvnv-M1-jp", "styles": ["Neutral"]},
        {"name": "my-voice", "styles": []},
    ]


def test_list_voices_empty(logged_in: TestClient, project: Project, fake: FakeVoiceClient) -> None:
    fake.voices = []

    assert logged_in.get(voices_url(project)).json() == []


@pytest.mark.parametrize("attribute", ["unavailable", "broken"])
def test_list_voices_unavailable(
    logged_in: TestClient, project: Project, fake: FakeVoiceClient, attribute: str
) -> None:
    """voice に接続できない・想定しない応答なら 503。"""
    setattr(fake, attribute, True)

    response = logged_in.get(voices_url(project))

    assert response.status_code == 503
    assert response.json() == UNAVAILABLE


# ---- 作成 ----


def test_create(
    logged_in: TestClient, db: Session, project: Project, member: User, fake: FakeVoiceClient
) -> None:
    """生成を queued で作り、201 で生成の情報を返す。

    操作ログに声・スタイル・文章の長さを記録する（文章は入れない）。voice には生成を送らない。
    """
    body = _body(text="こんにちは\nよろしく", speed=1.5, style_weight=3.5, pitch=0.8)

    response = logged_in.post(base_url(project), json=body)

    assert response.status_code == 201, response.text
    data = response.json()
    assert data == {
        "id": data["id"],
        "status": "queued",
        "queue_position": 0,
        "text": "こんにちは\nよろしく",
        "voice": "jvnv-F1-jp",
        "style": "Happy",
        "speed": 1.5,
        "style_weight": 3.5,
        "pitch": 0.8,
        "audio_size": None,
        "audio_seconds": None,
        "error_message": None,
        "created_at": data["created_at"],
        "started_at": None,
        "finished_at": None,
    }
    parse_datetime(data["created_at"])
    db.expire_all()
    row = db.get(VoiceGeneration, data["id"])
    assert row is not None
    assert row.project_id == project.id
    assert row.user_id == member.id
    assert (row.speed, row.style_weight, row.pitch) == (1.5, 3.5, 0.8)
    assert row.audio is None
    assert row.deleted_at is None
    assert fake.list_calls == 1
    assert fake.synthesized == []
    assert _audit_actions(db)[-1] == (
        "voice.generation.create",
        "voice_generation",
        data["id"],
        {"voice": "jvnv-F1-jp", "style": "Happy", "text_length": 10},
    )


def test_create_defaults(logged_in: TestClient, project: Project) -> None:
    """speed・style_weight・pitch は省略でき、どれも 1.0。"""
    body = _body()
    del body["speed"], body["style_weight"], body["pitch"]

    response = logged_in.post(base_url(project), json=body)

    assert response.status_code == 201, response.text
    data = response.json()
    assert (data["speed"], data["style_weight"], data["pitch"]) == (1.0, 1.0, 1.0)


@pytest.mark.parametrize("field", ["text", "voice", "style"])
def test_create_required(logged_in: TestClient, project: Project, field: str) -> None:
    """text・voice・style は省略できない（422）。"""
    body = _body()
    del body[field]

    assert logged_in.post(base_url(project), json=body).status_code == 422


@pytest.mark.parametrize(
    "overrides",
    [
        {"text": ""},
        {"text": "   \n"},
        {"text": "あ" * 301},
        {"text": "a\x00b"},
        {"text": None},
        {"voice": ""},
        {"voice": "a" * 101},
        {"voice": "a\x00b"},
        {"style": ""},
        {"style": "a" * 51},
        {"style": "a\x00b"},
        {"speed": 0.4},
        {"speed": 2.1},
        {"speed": 1.05},
        {"speed": "abc"},
        {"speed": None},
        {"style_weight": -0.1},
        {"style_weight": 10.1},
        {"style_weight": 2.55},
        {"pitch": 0.6},
        {"pitch": 1.4},
        {"pitch": 0.95},
    ],
)
def test_create_validation(
    logged_in: TestClient,
    db: Session,
    project: Project,
    fake: FakeVoiceClient,
    overrides: dict[str, object],
) -> None:
    """入力の決まりに合わなければ 422（voice には問い合わせない）。"""
    response = logged_in.post(base_url(project), json=_body(**overrides))

    assert response.status_code == 422, response.text
    assert _count(db) == 0
    assert fake.list_calls == 0


@pytest.mark.parametrize(
    "overrides",
    [
        {"text": "あ" * 300},
        {"text": "a"},
        {"speed": 0.5, "style_weight": 0.0, "pitch": 0.7},
        {"speed": 2.0, "style_weight": 10.0, "pitch": 1.3},
        {"speed": 2, "style_weight": 10, "pitch": 1},
        {"speed": 0.7, "style_weight": 0.3, "pitch": 1.1},
    ],
)
def test_create_boundaries(
    logged_in: TestClient, project: Project, overrides: dict[str, object]
) -> None:
    """境界の値は受け付ける。"""
    response = logged_in.post(base_url(project), json=_body(**overrides))

    assert response.status_code == 201, response.text


@pytest.mark.parametrize(
    ("field", "sent", "saved"),
    [
        ("speed", 0.7, 0.7),
        ("speed", 2, 2.0),
        ("style_weight", 0.3, 0.3),
        ("style_weight", 9.9, 9.9),
        ("pitch", 1.1, 1.1),
    ],
)
def test_create_tenths(
    logged_in: TestClient, db: Session, project: Project, field: str, sent: float, saved: float
) -> None:
    """数は小数第 1 位までの数で保存し、そのままの値で返す。"""
    response = logged_in.post(base_url(project), json=_body(**{field: sent}))

    assert response.status_code == 201, response.text
    assert response.json()[field] == saved
    generation = db.scalars(select(VoiceGeneration)).one()
    db.refresh(generation)
    assert getattr(generation, field) == saved


def test_create_voice_not_found(
    logged_in: TestClient, db: Session, project: Project, fake: FakeVoiceClient
) -> None:
    """声が voice にないなら 400。"""
    response = logged_in.post(base_url(project), json=_body(voice="unknown"))

    assert response.status_code == 400
    assert response.json() == {"detail": "声「unknown」が見つかりません"}
    assert _count(db) == 0


def test_create_style_not_found(logged_in: TestClient, db: Session, project: Project) -> None:
    """スタイルが声にないなら 400。"""
    response = logged_in.post(base_url(project), json=_body(voice="jvnv-M1-jp", style="Happy"))

    assert response.status_code == 400
    assert response.json() == {"detail": "声「jvnv-M1-jp」にスタイル「Happy」がありません"}
    assert _count(db) == 0


@pytest.mark.parametrize("attribute", ["unavailable", "broken"])
def test_create_voice_unavailable(
    logged_in: TestClient, db: Session, project: Project, fake: FakeVoiceClient, attribute: str
) -> None:
    """voice に接続できない・想定しない応答なら 503（生成は作らない）。"""
    setattr(fake, attribute, True)

    response = logged_in.post(base_url(project), json=_body())

    assert response.status_code == 503
    assert response.json() == UNAVAILABLE
    assert _count(db) == 0


def test_create_limit(
    logged_in: TestClient,
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    project: Project,
    member: User,
    other: User,
) -> None:
    """自分の queued・running のボイスの生成が、すべてのプロジェクトを通して 3 件あれば 409。"""
    another = create_project(name="別のプロジェクト", voice=True)
    add_member(another, member)
    make_voice_generation(db, project, member, status="queued")
    make_voice_generation(db, project, member, status="running")
    make_voice_generation(db, another, member, status="queued")
    # 終わった生成・ほかのユーザーの生成は数えない
    for status in ("completed", "error", "canceled"):
        make_voice_generation(db, project, member, status=status)
    make_voice_generation(db, project, other, status="queued")

    response = logged_in.post(base_url(project), json=_body())

    assert response.status_code == 409
    assert response.json() == {"detail": "生成の待ちは 3 件までです。終わるまで待ってください"}
    assert _count(db) == 7


@pytest.mark.parametrize("other_kind", ["image", "sound"])
def test_create_limit_separate_from_image_and_sound(
    logged_in: TestClient,
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    member: User,
    other_kind: str,
) -> None:
    """画像生成・効果音の待ちは数えない（それぞれの 3 件とは別）。"""
    project = create_project(name="両方", image=True, sound=True, voice=True)
    add_member(project, member)
    make_other = make_generation if other_kind == "image" else make_sound_generation
    for _ in range(3):
        make_other(db, project, member, status="queued")
    make_voice_generation(db, project, member, status="queued")
    make_voice_generation(db, project, member, status="running")

    response = logged_in.post(base_url(project), json=_body())

    assert response.status_code == 201


def test_create_422_before_400(
    logged_in: TestClient, project: Project, fake: FakeVoiceClient
) -> None:
    """入力の誤りと、声がないのが両方なら 422。"""
    response = logged_in.post(base_url(project), json=_body(voice="unknown", speed=3))

    assert response.status_code == 422
    assert fake.list_calls == 0


@pytest.mark.parametrize(
    ("overrides", "setup", "expected"),
    [
        ({"voice": "unknown"}, None, 400),
        ({}, "unavailable", 503),
    ],
    ids=["400", "503"],
)
def test_create_voice_check_before_409(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    fake: FakeVoiceClient,
    overrides: dict[str, object],
    setup: str | None,
    expected: int,
) -> None:
    """声・スタイルの確認（400・503）は、3 件の上限（409）より先。"""
    for _ in range(3):
        make_voice_generation(db, project, member, status="queued")
    if setup is not None:
        setattr(fake, setup, True)

    response = logged_in.post(base_url(project), json=_body(**overrides))

    assert response.status_code == expected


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
    """queue_position は、自分より先にある queued・running のボイスの生成の数。

    ほかのユーザーの分も数え、効果音の待ちは数えない。queued 以外は null。
    """
    sound_project = create_project(name="効果音", sound=True)
    add_member(sound_project, member)
    make_sound_generation(db, sound_project, member, status="queued")
    make_voice_generation(db, project, other, status="completed")
    make_voice_generation(db, project, other, status="running")
    first = make_voice_generation(db, project, member, status="queued")
    make_voice_generation(db, project, member, status="canceled")
    make_voice_generation(db, project, other, status="queued")
    second = make_voice_generation(db, project, member, status="queued")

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
    fake: FakeVoiceClient,
) -> None:
    """自分の生成だけを新しい順に返す（削除した生成・ほかのプロジェクトの生成は含めない）。

    voice には問い合わせない。
    """
    another = create_project(name="別のプロジェクト", voice=True)
    add_member(another, member)
    old = make_voice_generation(db, project, member, status="completed", audio=FLAC)
    make_voice_generation(db, project, member, status="completed", deleted=True)
    make_voice_generation(db, project, other, status="completed")
    make_voice_generation(db, another, member, status="completed")
    failed = make_voice_generation(db, project, member, status="error", error_message="失敗")
    new = make_voice_generation(db, project, member, status="queued")

    response = logged_in.get(base_url(project))

    assert response.status_code == 200
    data = response.json()
    assert [g["id"] for g in data] == [new.id, failed.id, old.id]
    assert data[1]["error_message"] == "失敗"
    assert data[1]["audio_size"] is None
    assert data[1]["audio_seconds"] is None
    assert data[2]["audio_size"] == len(FLAC)
    assert data[2]["audio_seconds"] == 4.2
    assert "audio" not in data[2]
    assert fake.list_calls == 0


def test_list_empty(logged_in: TestClient, project: Project) -> None:
    assert logged_in.get(base_url(project)).json() == []


def test_get(logged_in: TestClient, db: Session, project: Project, member: User) -> None:
    """生成の情報。completed なら audio_size・audio_seconds を返す。"""
    generation = make_voice_generation(
        db, project, member, status="completed", audio=FLAC, audio_seconds=12.3
    )

    response = logged_in.get(f"{base_url(project)}/{generation.id}")

    assert response.status_code == 200
    data = response.json()
    assert data["id"] == generation.id
    assert data["status"] == "completed"
    assert data["queue_position"] is None
    assert data["text"] == TEXT
    assert data["voice"] == "jvnv-F1-jp"
    assert data["style"] == "Neutral"
    assert data["audio_size"] == len(FLAC)
    assert data["audio_seconds"] == 12.3
    assert data["started_at"] is not None
    assert data["finished_at"] is not None


# ---- 取り消し ----


@pytest.mark.parametrize("status", ["queued", "running"])
def test_cancel(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    fake: FakeVoiceClient,
    status: str,
) -> None:
    """queued・running の生成は canceled にし、finished_at を入れる（voice には何も送らない）。

    操作ログを記録する。
    """
    generation = make_voice_generation(db, project, member, status=status)

    response = logged_in.post(f"{base_url(project)}/{generation.id}/cancel", json={})

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["status"] == "canceled"
    assert data["queue_position"] is None
    assert data["finished_at"] is not None
    db.expire_all()
    row = db.get(VoiceGeneration, generation.id)
    assert row is not None
    assert row.status == "canceled"
    assert fake.list_calls == 0
    assert fake.synthesized == []
    assert _audit_actions(db)[-1] == (
        "voice.generation.cancel",
        "voice_generation",
        generation.id,
        {},
    )


@pytest.mark.parametrize("status", ["completed", "error", "canceled"])
def test_cancel_finished(
    logged_in: TestClient, db: Session, project: Project, member: User, status: str
) -> None:
    """待ち・生成中でない生成は 409。"""
    generation = make_voice_generation(db, project, member, status=status)

    response = logged_in.post(f"{base_url(project)}/{generation.id}/cancel", json={})

    assert response.status_code == 409
    assert response.json() == {"detail": "待ち・生成中の生成だけ取り消せます"}
    db.expire_all()
    row = db.get(VoiceGeneration, generation.id)
    assert row is not None
    assert row.status == status


# ---- 削除 ----


@pytest.mark.parametrize("status", ["completed", "error", "canceled"])
def test_delete(
    logged_in: TestClient, db: Session, project: Project, member: User, status: str
) -> None:
    """削除した日時を入れるだけで、行と音は残す。以降は 404。操作ログを記録する。"""
    audio = FLAC if status == "completed" else None
    generation = make_voice_generation(db, project, member, status=status, audio=audio)

    response = logged_in.delete(f"{base_url(project)}/{generation.id}", headers=JSON_HEADERS)

    assert response.status_code == 204
    assert response.content == b""
    db.expire_all()
    row = db.get(VoiceGeneration, generation.id)
    assert row is not None
    assert row.deleted_at is not None
    assert row.audio == audio
    assert logged_in.get(f"{base_url(project)}/{generation.id}").status_code == 404
    assert logged_in.get(base_url(project)).json() == []
    assert _audit_actions(db)[-1] == (
        "voice.generation.delete",
        "voice_generation",
        generation.id,
        {},
    )


@pytest.mark.parametrize("status", ["queued", "running"])
def test_delete_active(
    logged_in: TestClient, db: Session, project: Project, member: User, status: str
) -> None:
    """待ち・生成中の生成は削除できない（409）。"""
    generation = make_voice_generation(db, project, member, status=status)

    response = logged_in.delete(f"{base_url(project)}/{generation.id}", headers=JSON_HEADERS)

    assert response.status_code == 409
    assert response.json() == {"detail": "生成中は削除できません。取り消してから削除してください"}
    db.expire_all()
    row = db.get(VoiceGeneration, generation.id)
    assert row is not None
    assert row.deleted_at is None


# ---- 音の取得 ----


def test_get_audio(logged_in: TestClient, db: Session, project: Project, member: User) -> None:
    """FLAC のバイト列を audio/flac で返す。ブラウザに1日持たせる。

    Content-Disposition は付けない（ファイル名は画面が付ける）。
    """
    generation = make_voice_generation(db, project, member, status="completed", audio=FLAC)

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
    generation = make_voice_generation(db, project, member, status=status)

    response = logged_in.get(f"{base_url(project)}/{generation.id}/audio")

    assert response.status_code == 404
    assert response.json() == AUDIO_NOT_FOUND


# ---- API ドキュメント（frontend の型の名前） ----


def test_openapi(client: TestClient) -> None:
    """型の名前（28_api_voice.md の「8.」）と、音の取得の audio/flac を載せる。"""
    spec = client.get("/api/openapi.json").json()
    schemas = spec["components"]["schemas"]
    for name in (
        "VoiceInfo",
        "VoiceGeneration",
        "VoiceGenerationCreateRequest",
        "VoiceGenerationCancelRequest",
    ):
        assert name in schemas
    assert schemas["VoiceGeneration"]["properties"]["status"]["enum"] == [
        "queued",
        "running",
        "completed",
        "error",
        "canceled",
    ]
    paths = spec["paths"]
    audio_get = paths["/api/projects/{project_id}/voice-generations/{generation_id}/audio"]["get"]
    assert "audio/flac" in audio_get["responses"]["200"]["content"]
    create = paths["/api/projects/{project_id}/voice-generations"]["post"]
    assert create["responses"]["201"]["content"]["application/json"]["schema"] == {
        "$ref": "#/components/schemas/VoiceGeneration"
    }
    voices = paths["/api/projects/{project_id}/voices"]["get"]
    assert voices["responses"]["200"]["content"]["application/json"]["schema"]["items"] == {
        "$ref": "#/components/schemas/VoiceInfo"
    }
    assert "voice" in schemas["ProjectFeatures"]["properties"]


def test_created_at_is_recent(logged_in: TestClient, project: Project) -> None:
    """created_at は作った日時。"""
    before = datetime.now(UTC)
    response = logged_in.post(base_url(project), json=_body())
    created_at = parse_datetime(response.json()["created_at"])
    assert before <= created_at <= datetime.now(UTC)
