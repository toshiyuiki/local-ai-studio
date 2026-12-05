"""画像生成の API（/api/projects/{project_id}/image-generations...、
/api/projects/{project_id}/generated-images/{image_id}）のテスト。23_api_image.md の「6.」「9.」。
"""

import threading
from datetime import UTC, datetime
from decimal import Decimal

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models import GeneratedImage, ImageGeneration, Project, User
from app.services.audit import AuditActor
from app.services.generations import ActiveGenerationsLimitError
from app.services.image_generations import GenerationParams, create_generation
from tests.conftest import (
    CHAT_DISABLED,
    JSON_HEADERS,
    PROJECT_NOT_FOUND,
    TEST_IMAGE_MODEL,
    TEST_LORA,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    allow_image_model,
    allow_lora,
    login_as,
    make_generation,
    parse_datetime,
)
from tests.fake_comfyui import FAKE_PNG_SIGNATURE, FakeComfyUIClient

GENERATION_NOT_FOUND = {"detail": "生成が見つかりません"}
IMAGE_NOT_FOUND = {"detail": "画像が見つかりません"}
FEATURE_DISABLED = CHAT_DISABLED
PNG = FAKE_PNG_SIGNATURE + b"image-0"


@pytest.fixture
def member(create_user: UserFactory) -> User:
    """生成を使うユーザー（login_id は yamada）。"""
    return create_user()


@pytest.fixture
def other(create_user: UserFactory) -> User:
    """同じプロジェクトのほかのユーザー。"""
    return create_user(login_id="suzuki", display_name="鈴木")


@pytest.fixture
def project(
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    member: User,
    other: User,
) -> Project:
    """画像生成が有効で、member と other が参加し、モデルと LoRA を許可したプロジェクト。"""
    project = create_project(image=True)
    add_member(project, member)
    add_member(project, other)
    allow_image_model(db, project, TEST_IMAGE_MODEL)
    allow_lora(db, project, TEST_LORA)
    allow_lora(db, project, "detail.safetensors")
    return project


@pytest.fixture
def logged_in(client: TestClient, member: User) -> TestClient:
    """member でログインした client。"""
    login_as(client, member.login_id)
    return client


def base_url(project: Project | int) -> str:
    project_id = project if isinstance(project, int) else project.id
    return f"/api/projects/{project_id}/image-generations"


def image_url(project: Project | int, image_id: int) -> str:
    project_id = project if isinstance(project, int) else project.id
    return f"/api/projects/{project_id}/generated-images/{image_id}"


def _body(**overrides: object) -> dict[str, object]:
    body: dict[str, object] = {
        "prompt": "a cute cat sitting on a desk, illustration",
        "negative_prompt": "blurry, low quality",
        "model": TEST_IMAGE_MODEL,
        "loras": [{"name": TEST_LORA, "strength": 1.0}],
        "width": 512,
        "height": 512,
        "sampler": "lcm",
        "steps": 4,
        "cfg": 1.5,
        "seed": None,
        "batch_size": 1,
    }
    body.update(overrides)
    return body


def _image_id(db: Session, generation: ImageGeneration, index: int = 0) -> int:
    image_id = db.scalar(
        select(GeneratedImage.id).where(
            GeneratedImage.generation_id == generation.id, GeneratedImage.image_index == index
        )
    )
    assert image_id is not None
    return image_id


# ---- 共通の確認 ----


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "", None),
        ("POST", "", _body()),
        ("GET", "/{gid}", None),
        ("POST", "/{gid}/cancel", {}),
        ("DELETE", "/{gid}", None),
    ],
    ids=["list", "create", "get", "cancel", "delete"],
)
class TestCommonChecks:
    """すべての生成の API で、共通の確認を同じ順で行う。"""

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
        generation = make_generation(db, project, member)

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
        generation = make_generation(db, project, member)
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
        generation = make_generation(db, project, member)
        project.is_archived = True
        db.commit()

        response = self._call(logged_in, method, path, body, project.id, generation.id)

        assert response.status_code == 404
        assert response.json() == PROJECT_NOT_FOUND

    def test_image_disabled(
        self,
        logged_in: TestClient,
        db: Session,
        project: Project,
        member: User,
        method: str,
        path: str,
        body: dict[str, object] | None,
    ) -> None:
        """画像生成が無効なら 403（過去の生成も見られない）。"""
        generation = make_generation(db, project, member, status="completed")
        project.image_enabled = False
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
    ],
    ids=["get", "cancel", "delete"],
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
        generation = make_generation(db, project, other, status="completed")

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
        generation = make_generation(db, project, member, status="completed", deleted=True)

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
        another = create_project(name="別のプロジェクト", image=True)
        add_member(another, member)
        generation = make_generation(db, another, member, status="completed")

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
    """生成を queued で作り、201 で生成の情報を返す。"""
    body = _body(
        loras=[
            {"name": "detail.safetensors", "strength": -0.555},
            {"name": TEST_LORA, "strength": 1.0},
        ],
        width=768,
        height=512,
        sampler="euler",
        steps=20,
        cfg=7.04,
        seed=12345,
        batch_size=4,
    )

    response = logged_in.post(base_url(project), json=body)

    assert response.status_code == 201, response.text
    data = response.json()
    assert data == {
        "id": data["id"],
        "status": "queued",
        "queue_position": 0,
        "prompt": body["prompt"],
        "negative_prompt": body["negative_prompt"],
        "model": TEST_IMAGE_MODEL,
        # 強さは小数第2位、CFG は小数第1位で丸める
        "loras": [
            {"name": "detail.safetensors", "strength": -0.56},
            {"name": TEST_LORA, "strength": 1.0},
        ],
        "width": 768,
        "height": 512,
        "sampler": "euler",
        "steps": 20,
        "cfg": 7.0,
        "seed": 12345,
        "batch_size": 4,
        "images": [],
        "error_message": None,
        "created_at": data["created_at"],
        "started_at": None,
        "finished_at": None,
    }
    parse_datetime(data["created_at"])
    row = db.get(ImageGeneration, data["id"])
    assert row is not None
    assert row.project_id == project.id
    assert row.user_id == member.id
    assert row.model_name == TEST_IMAGE_MODEL
    assert row.cfg == Decimal("7.0")
    assert row.loras == [
        {"name": "detail.safetensors", "strength": -0.56},
        {"name": TEST_LORA, "strength": 1.0},
    ]
    assert row.comfyui_prompt_id is None
    assert row.deleted_at is None


def test_create_defaults(logged_in: TestClient, db: Session, project: Project) -> None:
    """negative_prompt・loras・seed は省略できる。seed は backend が 0〜4294967295 から決める。"""
    body = _body()
    del body["negative_prompt"], body["loras"], body["seed"]

    response = logged_in.post(base_url(project), json=body)

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["negative_prompt"] == ""
    assert data["loras"] == []
    assert isinstance(data["seed"], int)
    assert 0 <= data["seed"] <= 4294967295
    row = db.get(ImageGeneration, data["id"])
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
        {"prompt": "a" * 1001},
        {"prompt": "a\x00b"},
        {"negative_prompt": "a" * 1001},
        {"negative_prompt": "a\x00b"},
        {"loras": [{"name": f"l{i}", "strength": 1.0} for i in range(4)]},
        {"loras": [{"name": TEST_LORA, "strength": 1.0}, {"name": TEST_LORA, "strength": 0.5}]},
        {"loras": [{"name": TEST_LORA, "strength": 2.01}]},
        {"loras": [{"name": TEST_LORA, "strength": -2.01}]},
        {"loras": [{"name": TEST_LORA}]},
        {"width": 768, "height": 768},
        {"width": 256, "height": 256},
        {"width": 512, "height": 1024},
        {"sampler": "dpmpp_2m"},
        {"steps": 0},
        {"steps": 31},
        {"steps": 4.5},
        {"cfg": 0.9},
        {"cfg": 10.1},
        {"seed": -1},
        {"seed": 4294967296},
        {"batch_size": 0},
        {"batch_size": 5},
        {"prompt": None},
        {"model": None},
    ],
)
def test_create_validation(
    logged_in: TestClient, db: Session, project: Project, overrides: dict[str, object]
) -> None:
    """入力の決まりに合わなければ 422。"""
    response = logged_in.post(base_url(project), json=_body(**overrides))

    assert response.status_code == 422, response.text
    assert db.scalars(select(ImageGeneration)).all() == []


@pytest.mark.parametrize(
    "overrides",
    [
        {"prompt": "a" * 1000, "negative_prompt": "b" * 1000},
        {"loras": [{"name": TEST_LORA, "strength": -2.0}]},
        {"loras": [{"name": TEST_LORA, "strength": 2.0}]},
        {"width": 512, "height": 768},
        {"width": 768, "height": 512},
        {"steps": 1, "cfg": 1.0, "seed": 0, "batch_size": 1},
        {"steps": 30, "cfg": 10.0, "seed": 4294967295, "batch_size": 4},
    ],
)
def test_create_boundaries(
    logged_in: TestClient, project: Project, overrides: dict[str, object]
) -> None:
    """境界の値は受け付ける。"""
    response = logged_in.post(base_url(project), json=_body(**overrides))

    assert response.status_code == 201, response.text


def test_create_model_not_allowed(logged_in: TestClient, db: Session, project: Project) -> None:
    """許可していないモデルは 400。"""
    response = logged_in.post(base_url(project), json=_body(model="other.safetensors"))

    assert response.status_code == 400
    assert response.json() == {"detail": "このモデルはこのプロジェクトでは使えません"}
    assert db.scalars(select(ImageGeneration)).all() == []


def test_create_model_allowed_in_other_project(
    logged_in: TestClient, db: Session, create_project: ProjectFactory, project: Project
) -> None:
    """ほかのプロジェクトで許可しているだけのモデル・LoRA も 400。"""
    another = create_project(name="別のプロジェクト", image=True)
    allow_image_model(db, another, "other.safetensors")
    allow_lora(db, another, "other-lora.safetensors")

    model_response = logged_in.post(base_url(project), json=_body(model="other.safetensors"))
    lora_response = logged_in.post(
        base_url(project), json=_body(loras=[{"name": "other-lora.safetensors", "strength": 1}])
    )

    assert model_response.status_code == 400
    assert lora_response.status_code == 400


def test_create_lora_not_allowed(logged_in: TestClient, project: Project) -> None:
    """許可していない LoRA は 400。名前をメッセージに付ける。"""
    loras = [
        {"name": "x.safetensors", "strength": 1.0},
        {"name": TEST_LORA, "strength": 1.0},
        {"name": "y.safetensors", "strength": 1.0},
    ]

    response = logged_in.post(base_url(project), json=_body(loras=loras))

    assert response.status_code == 400
    assert response.json() == {
        "detail": "この LoRA はこのプロジェクトでは使えません：x.safetensors、y.safetensors"
    }


def test_create_422_before_400(logged_in: TestClient, project: Project) -> None:
    """入力の誤りと許可していないモデルが両方あれば 422。"""
    response = logged_in.post(base_url(project), json=_body(model="other", steps=0))

    assert response.status_code == 422


def test_create_limit(
    logged_in: TestClient,
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    project: Project,
    member: User,
    other: User,
) -> None:
    """自分の queued・running の生成が、すべてのプロジェクトを通して 3 件あれば 409。"""
    another = create_project(name="別のプロジェクト", image=True)
    add_member(another, member)
    make_generation(db, project, member, status="queued")
    make_generation(db, project, member, status="running")
    make_generation(db, another, member, status="queued")
    # 終わった生成・ほかのユーザーの生成は数えない
    for status in ("completed", "error", "canceled"):
        make_generation(db, project, member, status=status)
    make_generation(db, project, other, status="queued")

    response = logged_in.post(base_url(project), json=_body())

    assert response.status_code == 409
    assert response.json() == {"detail": "生成の待ちは 3 件までです。終わるまで待ってください"}
    assert len(db.scalars(select(ImageGeneration)).all()) == 7


def test_create_below_limit(
    logged_in: TestClient, db: Session, project: Project, member: User
) -> None:
    """2 件までなら作れる。削除した終わった生成は数えない。"""
    make_generation(db, project, member, status="queued")
    make_generation(db, project, member, status="running")
    make_generation(db, project, member, status="completed", deleted=True)

    response = logged_in.post(base_url(project), json=_body())

    assert response.status_code == 201


def test_create_limit_with_concurrent_create(db: Session, project: Project, member: User) -> None:
    """同じユーザーが同時に作っても、上限を超えない（ユーザーの行のロックを待ってから数える）。

    ほかのセッションがユーザーの行をロックして 3 件目を作っている間（まだコミットしていない）に
    作ろうとすると、ロックを待ち、ほかのセッションのコミットのあとに数えて上限になる。
    """
    make_generation(db, project, member, status="queued")
    make_generation(db, project, member, status="running")
    params = GenerationParams(
        prompt="a dog",
        negative_prompt="",
        model=TEST_IMAGE_MODEL,
        loras=[],
        width=512,
        height=512,
        sampler="lcm",
        steps=4,
        cfg=1.5,
        seed=1,
        batch_size=1,
    )
    actor = AuditActor.of(member)
    outcome: list[object] = []

    def create_in_other_session() -> None:
        with SessionLocal() as session:
            try:
                outcome.append(create_generation(session, project.id, actor, params))
            except ActiveGenerationsLimitError as error:
                outcome.append(error)

    with SessionLocal() as first:
        # 作成と同じロックを取り、3 件目を作る（まだコミットしない）
        first.execute(select(User.id).where(User.id == member.id).with_for_update(key_share=True))
        make_generation(first, project, member, status="queued", commit=False)
        thread = threading.Thread(target=create_in_other_session)
        thread.start()
        # ロックを待っている間は終わらない
        thread.join(timeout=1.0)
        assert thread.is_alive()
        first.commit()
    thread.join(timeout=10.0)

    assert not thread.is_alive()
    assert len(outcome) == 1
    assert isinstance(outcome[0], ActiveGenerationsLimitError)
    db.expire_all()
    assert len(db.scalars(select(ImageGeneration)).all()) == 3


def test_create_400_before_409(
    logged_in: TestClient, db: Session, project: Project, member: User
) -> None:
    """許可していないモデルと 3 件の上限が両方なら 400。"""
    for _ in range(3):
        make_generation(db, project, member, status="queued")

    response = logged_in.post(base_url(project), json=_body(model="other.safetensors"))

    assert response.status_code == 400


# ---- 待ちの順番・一覧・取得 ----


def test_queue_position(
    logged_in: TestClient, db: Session, project: Project, member: User, other: User
) -> None:
    """queue_position は、自分より先にある queued・running の生成の数（ほかのユーザーの分も）。

    queued 以外は null。
    """
    make_generation(db, project, other, status="completed")
    running = make_generation(db, project, other, status="running")
    first = make_generation(db, project, member, status="queued")
    make_generation(db, project, member, status="canceled")
    make_generation(db, project, other, status="queued")
    second = make_generation(db, project, member, status="queued")

    by_id = {g["id"]: g for g in logged_in.get(base_url(project)).json()}

    assert by_id[first.id]["queue_position"] == 1
    assert by_id[second.id]["queue_position"] == 3
    assert all(g["queue_position"] is None for g in by_id.values() if g["status"] != "queued")
    assert running.id not in by_id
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
    """自分の生成の一覧を新しい順（id の大きい順）に返す。

    削除した生成・ほかのユーザーの生成・ほかのプロジェクトの生成は含めない。
    """
    another = create_project(name="別のプロジェクト", image=True)
    add_member(another, member)
    first = make_generation(db, project, member, status="completed", images=[PNG, PNG + b"1"])
    make_generation(db, project, member, status="completed", deleted=True)
    make_generation(db, project, other, status="completed")
    make_generation(db, another, member, status="completed")
    error = make_generation(
        db, project, member, status="error", error_message="ComfyUI に接続できません"
    )
    queued = make_generation(db, project, member)

    response = logged_in.get(base_url(project))

    assert response.status_code == 200
    data = response.json()
    assert [g["id"] for g in data] == [queued.id, error.id, first.id]
    assert data[1]["error_message"] == "ComfyUI に接続できません"
    assert data[1]["images"] == []
    assert data[2]["images"] == [
        {"id": _image_id(db, first, 0), "index": 0},
        {"id": _image_id(db, first, 1), "index": 1},
    ]
    assert data[2]["started_at"] is not None
    assert data[2]["finished_at"] is not None


def test_list_empty(logged_in: TestClient, project: Project) -> None:
    response = logged_in.get(base_url(project))

    assert response.status_code == 200
    assert response.json() == []


def test_get(logged_in: TestClient, db: Session, project: Project, member: User) -> None:
    """生成の情報を返す。"""
    generation = make_generation(
        db,
        project,
        member,
        status="completed",
        loras=[{"name": TEST_LORA, "strength": 0.75}],
        images=[PNG],
    )

    response = logged_in.get(f"{base_url(project)}/{generation.id}")

    assert response.status_code == 200
    data = response.json()
    assert data["id"] == generation.id
    assert data["status"] == "completed"
    assert data["queue_position"] is None
    assert data["model"] == TEST_IMAGE_MODEL
    assert data["loras"] == [{"name": TEST_LORA, "strength": 0.75}]
    assert data["cfg"] == 1.5
    assert data["seed"] == 42
    assert data["images"] == [{"id": _image_id(db, generation), "index": 0}]


# ---- 取り消し ----


def test_cancel_queued(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    fake_comfyui: FakeComfyUIClient,
) -> None:
    """queued の生成は canceled にし、finished_at を入れる（ComfyUI は呼ばない）。"""
    generation = make_generation(db, project, member)

    response = logged_in.post(f"{base_url(project)}/{generation.id}/cancel", json={})

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["status"] == "canceled"
    assert data["queue_position"] is None
    assert data["started_at"] is None
    assert data["finished_at"] is not None
    db.expire_all()
    row = db.get(ImageGeneration, generation.id)
    assert row is not None
    assert row.status == "canceled"
    assert row.finished_at is not None
    assert fake_comfyui.canceled == []


def test_cancel_running(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    fake_comfyui: FakeComfyUIClient,
) -> None:
    """running の生成は canceled にし、ComfyUI に取り消しを送る。"""
    generation = make_generation(db, project, member, status="running", comfyui_prompt_id="p-1")

    response = logged_in.post(f"{base_url(project)}/{generation.id}/cancel", json={})

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "canceled"
    assert data["started_at"] is not None
    assert data["finished_at"] is not None
    assert fake_comfyui.canceled == ["p-1"]


def test_cancel_running_before_prompt_sent(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    fake_comfyui: FakeComfyUIClient,
) -> None:
    """running でも、まだ ComfyUI に送っていなければ（prompt_id がない）取り消しは送らない。"""
    generation = make_generation(db, project, member, status="running")

    response = logged_in.post(f"{base_url(project)}/{generation.id}/cancel", json={})

    assert response.status_code == 200
    assert response.json()["status"] == "canceled"
    assert fake_comfyui.canceled == []


def test_cancel_running_comfyui_unavailable(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    fake_comfyui: FakeComfyUIClient,
) -> None:
    """ComfyUI に接続できなくても、取り消しは成功にする。"""
    generation = make_generation(db, project, member, status="running", comfyui_prompt_id="p-1")
    fake_comfyui.unavailable = True

    response = logged_in.post(f"{base_url(project)}/{generation.id}/cancel", json={})

    assert response.status_code == 200
    assert response.json()["status"] == "canceled"
    assert fake_comfyui.canceled == ["p-1"]
    db.expire_all()
    row = db.get(ImageGeneration, generation.id)
    assert row is not None
    assert row.status == "canceled"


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
    generation = make_generation(db, project, member, status=status, comfyui_prompt_id="p-1")

    response = logged_in.post(f"{base_url(project)}/{generation.id}/cancel", json={})

    assert response.status_code == 409
    assert response.json() == {"detail": "待ち・生成中の生成だけ取り消せます"}
    db.expire_all()
    row = db.get(ImageGeneration, generation.id)
    assert row is not None
    assert row.status == status
    assert fake_comfyui.canceled == []


# ---- 削除 ----


@pytest.mark.parametrize("status", ["completed", "error", "canceled"])
def test_delete(
    logged_in: TestClient, db: Session, project: Project, member: User, status: str
) -> None:
    """削除した日時を入れるだけで、生成と画像のデータは残す。以降は 404。"""
    generation = make_generation(db, project, member, status=status, images=[PNG])
    image_id = _image_id(db, generation)

    response = logged_in.delete(f"{base_url(project)}/{generation.id}", headers=JSON_HEADERS)

    assert response.status_code == 204
    assert response.content == b""
    db.expire_all()
    row = db.get(ImageGeneration, generation.id)
    assert row is not None
    assert row.deleted_at is not None
    assert db.get(GeneratedImage, image_id) is not None
    assert logged_in.get(f"{base_url(project)}/{generation.id}").status_code == 404
    assert logged_in.get(base_url(project)).json() == []
    # 削除した生成の画像も 404
    image_response = logged_in.get(image_url(project, image_id))
    assert image_response.status_code == 404
    assert image_response.json() == IMAGE_NOT_FOUND


@pytest.mark.parametrize("status", ["queued", "running"])
def test_delete_active(
    logged_in: TestClient, db: Session, project: Project, member: User, status: str
) -> None:
    """待ち・生成中の生成は削除できない（409）。"""
    generation = make_generation(db, project, member, status=status)

    response = logged_in.delete(f"{base_url(project)}/{generation.id}", headers=JSON_HEADERS)

    assert response.status_code == 409
    assert response.json() == {"detail": "生成中は削除できません。取り消してから削除してください"}
    db.expire_all()
    row = db.get(ImageGeneration, generation.id)
    assert row is not None
    assert row.deleted_at is None


# ---- 画像の取得 ----


def test_get_image(logged_in: TestClient, db: Session, project: Project, member: User) -> None:
    """PNG のバイト列を image/png で返す。ブラウザに1日持たせる。"""
    generation = make_generation(db, project, member, status="completed", images=[PNG, PNG + b"x"])

    response = logged_in.get(image_url(project, _image_id(db, generation, 1)))

    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert response.headers["cache-control"] == "private, max-age=86400"
    assert response.content == PNG + b"x"


def test_get_image_other_user(
    logged_in: TestClient, db: Session, project: Project, other: User
) -> None:
    """ほかのユーザーの画像は 404。"""
    generation = make_generation(db, project, other, status="completed", images=[PNG])

    response = logged_in.get(image_url(project, _image_id(db, generation)))

    assert response.status_code == 404
    assert response.json() == IMAGE_NOT_FOUND


def test_get_image_other_project(
    logged_in: TestClient,
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    project: Project,
    member: User,
) -> None:
    """ほかのプロジェクトの自分の画像は 404。"""
    another = create_project(name="別のプロジェクト", image=True)
    add_member(another, member)
    generation = make_generation(db, another, member, status="completed", images=[PNG])

    response = logged_in.get(image_url(project, _image_id(db, generation)))

    assert response.status_code == 404
    assert response.json() == IMAGE_NOT_FOUND


def test_get_image_not_found(logged_in: TestClient, project: Project) -> None:
    response = logged_in.get(image_url(project, 999))

    assert response.status_code == 404
    assert response.json() == IMAGE_NOT_FOUND


@pytest.mark.parametrize("bad_id", [0, 2**63])
def test_get_image_id_out_of_range(logged_in: TestClient, project: Project, bad_id: int) -> None:
    assert logged_in.get(image_url(project, bad_id)).status_code == 422


def test_get_image_common_checks(
    client: TestClient,
    db: Session,
    create_user: UserFactory,
    project: Project,
    member: User,
) -> None:
    """画像の取得も、共通の確認（401・非メンバーの 404・画像生成が無効の 403）を行う。"""
    generation = make_generation(db, project, member, status="completed", images=[PNG])
    url = image_url(project, _image_id(db, generation))

    assert client.get(url).status_code == 401

    create_user(login_id="admin", role="admin")
    login_as(client, "admin")
    response = client.get(url)
    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND

    login_as(client, member.login_id)
    project.image_enabled = False
    db.commit()
    response = client.get(url)
    assert response.status_code == 403
    assert response.json() == FEATURE_DISABLED


# ---- API ドキュメント（frontend の型の名前） ----


def test_openapi(client: TestClient) -> None:
    """型の名前（23_api_image.md の「8.」）と、画像の取得の image/png を載せる。"""
    spec = client.get("/api/openapi.json").json()
    schemas = spec["components"]["schemas"]
    for name in (
        "ImageGeneration",
        "ImageGenerationCreateRequest",
        "ImageGenerationCancelRequest",
        "ImageGenerationLora",
        "GeneratedImage",
    ):
        assert name in schemas
    assert schemas["ImageGeneration"]["properties"]["status"]["enum"] == [
        "queued",
        "running",
        "completed",
        "error",
        "canceled",
    ]
    assert schemas["ImageGeneration"]["properties"]["sampler"]["enum"] == ["lcm", "euler"]
    image_get = spec["paths"]["/api/projects/{project_id}/generated-images/{image_id}"]["get"]
    assert "image/png" in image_get["responses"]["200"]["content"]
    paths = spec["paths"]
    create = paths["/api/projects/{project_id}/image-generations"]["post"]
    assert create["responses"]["201"]["content"]["application/json"]["schema"] == {
        "$ref": "#/components/schemas/ImageGeneration"
    }


def test_created_at_is_recent(logged_in: TestClient, project: Project) -> None:
    """created_at は作った日時。"""
    before = datetime.now(UTC)
    response = logged_in.post(base_url(project), json=_body())
    created_at = parse_datetime(response.json()["created_at"])
    assert before <= created_at <= datetime.now(UTC)
