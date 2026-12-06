"""画像検索の API（/api/projects/{project_id}/image-search、
/api/projects/{project_id}/library-images/{image_id}/...）のテスト。
25_api_image_search.md の「6.」「7.」「10.」。

並び順・スコア・しきい値の印は、テスト用 DB に特徴を入れて、pgvector の距離の計算を含めて確かめる。
問い合わせの画像の特徴は、image-embedder の偽物が返す値で決める。
"""

import math
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Float, literal, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import AuditLog, ImageLibrary, Project, User
from app.services.image_embedder import (
    ImageEmbedderError,
    ImageEmbedderInvalidImageError,
    ImageEmbedderTooManyPixelsError,
)
from app.services.image_files import IMAGE_MAX_BYTES
from app.services.image_search import score_expression
from tests.conftest import (
    CHAT_DISABLED,
    PROJECT_NOT_FOUND,
    TEST_JPEG,
    TEST_PNG,
    TEST_WEBP,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    assign_image_library,
    b64,
    login_as,
    make_image_library,
    make_library_image,
)
from tests.fake_image_embedder import (
    CHARACTER_DIMENSIONS,
    SIMILAR_DIMENSIONS,
    FakeImageEmbedderClient,
)
from tests.vectors import unit_vector

FEATURE_DISABLED = CHAT_DISABLED
LIBRARY_NOT_AVAILABLE = {"detail": "この画像ライブラリは使えません"}
IMAGE_NOT_FOUND = {"detail": "画像が見つかりません"}
LIBRARY_NOT_FOUND = {"detail": "画像ライブラリが見つかりません"}
IMAGE_TOO_LARGE = {"detail": "画像は 10MB までです"}
UNSUPPORTED_IMAGE_TYPE = {"detail": "登録できるのは JPEG・PNG・WebP の画像だけです"}
INVALID_IMAGE = {"detail": "画像として読み込めませんでした"}
TOO_MANY_PIXELS = {"detail": "画像の画素数が多すぎます（4,000 万画素まで）"}
IMAGE_EMBEDDER_UNAVAILABLE = {"detail": "画像の特徴を作るサービスに接続できません"}

# 問い合わせの画像（偽物の image-embedder は、このバイト列に決めた特徴を返す）
QUERY_IMAGE = TEST_PNG


def scored(score: float, dimensions: int) -> list[float]:
    """問い合わせの特徴（unit_vector(0, ...)）とのコサインが score になる、長さ 1 のベクトル。"""
    vector = [0.0] * dimensions
    vector[0] = score
    vector[1] = math.sqrt(1.0 - score * score)
    return vector


def character(score: float) -> list[float]:
    return scored(score, CHARACTER_DIMENSIONS)


def similar(score: float) -> list[float]:
    return scored(score, SIMILAR_DIMENSIONS)


@pytest.fixture
def member(create_user: UserFactory) -> User:
    """検索するユーザー（login_id は yamada）。"""
    return create_user()


@pytest.fixture
def library(db: Session) -> ImageLibrary:
    return make_image_library(db)


@pytest.fixture
def project(
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    member: User,
    library: ImageLibrary,
) -> Project:
    """画像検索が有効で、member が参加し、library を割り当てたプロジェクト。"""
    project = create_project(image_search=True)
    add_member(project, member)
    assign_image_library(db, project, library)
    return project


@pytest.fixture
def logged_in(client: TestClient, member: User) -> TestClient:
    """member でログインした client。"""
    login_as(client, member.login_id)
    return client


@pytest.fixture
def embedder(fake_image_embedder: FakeImageEmbedderClient) -> FakeImageEmbedderClient:
    """問い合わせの画像に、unit_vector(0, ...) の特徴を返す偽物。"""
    fake_image_embedder.character[QUERY_IMAGE] = unit_vector(0, CHARACTER_DIMENSIONS)
    fake_image_embedder.similar[QUERY_IMAGE] = unit_vector(0, SIMILAR_DIMENSIONS)
    return fake_image_embedder


def search_body(library: ImageLibrary, **overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {"library_id": library.id, "mode": "similar", "image": b64(QUERY_IMAGE)}
    body.update(overrides)
    return body


def search_url(project: Project) -> str:
    return f"/api/projects/{project.id}/image-search"


def search_logs(db: Session) -> list[AuditLog]:
    db.expire_all()
    return list(
        db.scalars(
            select(AuditLog).where(AuditLog.action == "image_search.search").order_by(AuditLog.id)
        ).all()
    )


def result_ids(response_json: dict[str, Any]) -> list[int]:
    return [row["image_id"] for row in response_json["results"]]


# ---- 検索：結果 ----


def test_similar_search_orders_by_score_and_marks_near_duplicates(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
    embedder: FakeImageEmbedderClient,
) -> None:
    """類似画像の検索：DINOv2 の特徴でスコアの高い順に並べ、しきい値以上に印を付ける。"""
    low = make_library_image(
        db, library, member, name="low.png", status="ready", similar=similar(0.3)
    )
    exact = make_library_image(
        db, library, member, name="exact.png", status="ready", similar=similar(1.0)
    )
    edge = make_library_image(
        db, library, member, name="edge.png", status="ready", similar=similar(0.8)
    )
    below = make_library_image(
        db, library, member, name="below.png", status="ready", similar=similar(0.799)
    )

    response = logged_in.post(search_url(project), json=search_body(library, mode="similar"))

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["mode"] == "similar"
    assert data["threshold"] == get_settings().image_similar_threshold == 0.8
    assert data["searched_count"] == 4
    assert data["results"] == [
        {
            "image_id": exact.id,
            "name": "exact.png",
            "width": 1200,
            "height": 1600,
            "score": 1.0,
            "is_near_duplicate": True,
        },
        {
            "image_id": edge.id,
            "name": "edge.png",
            "width": 1200,
            "height": 1600,
            "score": 0.8,
            "is_near_duplicate": True,
        },
        {
            "image_id": below.id,
            "name": "below.png",
            "width": 1200,
            "height": 1600,
            "score": 0.799,
            "is_near_duplicate": False,
        },
        {
            "image_id": low.id,
            "name": "low.png",
            "width": 1200,
            "height": 1600,
            "score": 0.3,
            "is_near_duplicate": False,
        },
    ]
    # 問い合わせの画像を image-embedder に送った
    assert embedder.calls == [QUERY_IMAGE]


def test_character_search_uses_clip_features_without_threshold(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
    embedder: FakeImageEmbedderClient,
) -> None:
    """同じキャラの検索：CLIP の特徴で並べ、しきい値は null、印は付けない。

    2 枚の画像は、CLIP と DINOv2 で順位が逆になるようにしてある。
    """
    first = make_library_image(
        db,
        library,
        member,
        name="a.png",
        status="ready",
        character=character(0.5),
        similar=similar(0.95),
    )
    second = make_library_image(
        db,
        library,
        member,
        name="b.png",
        status="ready",
        character=character(0.99),
        similar=similar(0.2),
    )

    response = logged_in.post(search_url(project), json=search_body(library, mode="character"))

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["mode"] == "character"
    assert data["threshold"] is None
    assert result_ids(data) == [second.id, first.id]
    assert [row["score"] for row in data["results"]] == [0.99, 0.5]
    assert [row["is_near_duplicate"] for row in data["results"]] == [False, False]

    # 同じ画像で類似画像を検索すると、順位が逆になる
    response = logged_in.post(search_url(project), json=search_body(library, mode="similar"))
    assert result_ids(response.json()) == [first.id, second.id]


def test_search_ties_are_ordered_by_image_id(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
    embedder: FakeImageEmbedderClient,
) -> None:
    """スコアが同じなら、画像の ID の小さい順。"""
    ids = [
        make_library_image(
            db, library, member, name=f"{index}.png", status="ready", similar=similar(0.5)
        ).id
        for index in range(3)
    ]
    top = make_library_image(
        db, library, member, name="top.png", status="ready", similar=similar(0.9)
    )

    response = logged_in.post(search_url(project), json=search_body(library))

    assert result_ids(response.json()) == [top.id, *ids]


def test_search_limit(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
    embedder: FakeImageEmbedderClient,
) -> None:
    """limit 件まで返す。searched_count は比べた画像の数。省略したら 20 件。"""
    images = [
        make_library_image(
            db,
            library,
            member,
            name=f"{index:02}.png",
            status="ready",
            similar=similar(0.9 - index * 0.01),
        )
        for index in range(22)
    ]

    response = logged_in.post(search_url(project), json=search_body(library, limit=2))
    assert response.status_code == 200, response.text
    assert response.json()["searched_count"] == 22
    assert result_ids(response.json()) == [images[0].id, images[1].id]

    response = logged_in.post(search_url(project), json=search_body(library))
    assert response.json()["searched_count"] == 22
    assert result_ids(response.json()) == [image.id for image in images[:20]]


def test_search_only_ready_images_of_the_library(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
    embedder: FakeImageEmbedderClient,
) -> None:
    """ライブラリの ready の画像だけを比べる（ほかの状態・ほかのライブラリの画像は除く）。"""
    ready = make_library_image(db, library, member, name="ready.png", status="ready")
    for status in ("pending", "processing", "error"):
        make_library_image(db, library, member, name=f"{status}.png", status=status)
    other_library = make_image_library(db, name="ほかのライブラリ")
    make_library_image(db, other_library, member, name="other.png", status="ready")

    response = logged_in.post(search_url(project), json=search_body(library))

    assert response.status_code == 200, response.text
    assert response.json()["searched_count"] == 1
    assert result_ids(response.json()) == [ready.id]


def test_search_with_no_ready_images_returns_empty(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
    embedder: FakeImageEmbedderClient,
) -> None:
    """ready の画像がなければ、searched_count は 0 で results は空。操作ログは記録する。"""
    make_library_image(db, library, member, name="pending.png", status="pending")

    response = logged_in.post(search_url(project), json=search_body(library, mode="character"))

    assert response.status_code == 200, response.text
    assert response.json() == {
        "mode": "character",
        "threshold": None,
        "searched_count": 0,
        "results": [],
    }
    assert [log.detail for log in search_logs(db)] == [{"mode": "character", "result_count": 0}]


def test_search_accepts_jpeg_and_webp(
    logged_in: TestClient,
    project: Project,
    library: ImageLibrary,
    embedder: FakeImageEmbedderClient,
) -> None:
    """JPEG・WebP の画像でも検索できる（形式は中身で確かめる）。"""
    for image in (TEST_JPEG, TEST_WEBP):
        response = logged_in.post(search_url(project), json=search_body(library, image=b64(image)))
        assert response.status_code == 200, response.text
    assert embedder.calls == [TEST_JPEG, TEST_WEBP]


@pytest.mark.parametrize(
    ("distance", "score"),
    [(0.0, 1.0), (0.2, 0.8), (0.12345, 0.877), (1.0, 0.0), (1.0001, 0.0), (2.0, -1.0)],
)
def test_score_expression(db: Session, distance: float, score: float) -> None:
    """スコアは「1 − コサイン距離」を DB で小数第 3 位まで。-0.0 にはならない。"""
    result = float(db.scalar(select(score_expression(literal(distance, Float)))))
    assert result == score
    assert math.copysign(1.0, result) == math.copysign(1.0, score)


def test_search_ties_use_rounded_score(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
    embedder: FakeImageEmbedderClient,
) -> None:
    """丸めると同じスコアになる画像は、丸める前の距離ではなく ID の小さい順に並ぶ。"""
    lower = make_library_image(
        db, library, member, name="lower.png", status="ready", similar=similar(0.9001)
    )
    higher = make_library_image(
        db, library, member, name="higher.png", status="ready", similar=similar(0.9004)
    )

    response = logged_in.post(search_url(project), json=search_body(library))

    data = response.json()
    assert result_ids(data) == [lower.id, higher.id]
    assert [row["score"] for row in data["results"]] == [0.9, 0.9]


# ---- 検索：操作ログ ----


def test_search_records_audit_log(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
    embedder: FakeImageEmbedderClient,
) -> None:
    """結果を返せたら image_search.search を記録する（問い合わせの画像は入れない）。"""
    for index in range(3):
        make_library_image(db, library, member, name=f"{index}.png", status="ready")

    response = logged_in.post(search_url(project), json=search_body(library, limit=2))

    assert response.status_code == 200, response.text
    logs = search_logs(db)
    assert len(logs) == 1
    log = logs[0]
    assert log.user_id == member.id
    assert log.login_id == member.login_id
    assert log.project_id == project.id
    assert log.target_type == "image_library"
    assert log.target_id == library.id
    assert log.detail == {"mode": "similar", "result_count": 2}


@pytest.mark.parametrize(
    ("error", "expected_status", "expected"),
    [
        (ImageEmbedderInvalidImageError(), 400, INVALID_IMAGE),
        (ImageEmbedderTooManyPixelsError(), 400, TOO_MANY_PIXELS),
        (ImageEmbedderError(), 503, IMAGE_EMBEDDER_UNAVAILABLE),
    ],
)
def test_search_image_embedder_errors(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
    embedder: FakeImageEmbedderClient,
    error: Exception,
    expected_status: int,
    expected: dict[str, str],
) -> None:
    """image-embedder の読めない画像・画素数は 400、想定しない応答は 503。操作ログは記録しない。"""
    make_library_image(db, library, member, status="ready")
    embedder.error = error

    response = logged_in.post(search_url(project), json=search_body(library))

    assert response.status_code == expected_status
    assert response.json() == expected
    assert search_logs(db) == []


def test_search_image_embedder_unavailable(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    embedder: FakeImageEmbedderClient,
) -> None:
    """image-embedder に接続できなければ 503。操作ログは記録しない。"""
    embedder.unavailable = True

    response = logged_in.post(search_url(project), json=search_body(library))

    assert response.status_code == 503
    assert response.json() == IMAGE_EMBEDDER_UNAVAILABLE
    assert search_logs(db) == []


def test_search_library_archived_while_waiting_for_image_embedder(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
    embedder: FakeImageEmbedderClient,
) -> None:
    """image-embedder を待つ間にライブラリをアーカイブしたら 400。操作ログは記録しない。"""
    make_library_image(db, library, member, status="ready")
    original_embed = embedder.embed

    async def archive_then_embed(image: bytes) -> Any:
        library.is_archived = True
        db.commit()
        return await original_embed(image)

    embedder.embed = archive_then_embed  # type: ignore[method-assign]

    response = logged_in.post(search_url(project), json=search_body(library))

    assert response.status_code == 400
    assert response.json() == LIBRARY_NOT_AVAILABLE
    assert search_logs(db) == []


# ---- 検索：入力の確認 ----


@pytest.mark.parametrize(
    "overrides",
    [
        {"mode": "other"},
        {"mode": None},
        {"limit": 0},
        {"limit": 51},
        {"library_id": 0},
        {"library_id": 2**63},
        {"image": "not base64!"},
        {"image": "data:image/png;base64," + b64(TEST_PNG)},
        {"image": b64(TEST_PNG)[:-1]},
    ],
)
def test_search_validation_errors(
    logged_in: TestClient,
    project: Project,
    library: ImageLibrary,
    embedder: FakeImageEmbedderClient,
    overrides: dict[str, Any],
) -> None:
    """mode・limit・library_id の範囲の外、正しくない base64 は 422。"""
    response = logged_in.post(search_url(project), json=search_body(library, **overrides))

    assert response.status_code == 422
    assert embedder.calls == []


@pytest.mark.parametrize("missing", ["library_id", "mode", "image"])
def test_search_requires_fields(
    logged_in: TestClient,
    project: Project,
    library: ImageLibrary,
    embedder: FakeImageEmbedderClient,
    missing: str,
) -> None:
    body = search_body(library)
    del body[missing]

    response = logged_in.post(search_url(project), json=body)

    assert response.status_code == 422


@pytest.mark.parametrize(
    ("image", "expected"),
    [
        (b"", IMAGE_TOO_LARGE),
        (TEST_PNG + b"\x00" * (IMAGE_MAX_BYTES + 1 - len(TEST_PNG)), IMAGE_TOO_LARGE),
        (b"GIF89a-body", UNSUPPORTED_IMAGE_TYPE),
    ],
)
def test_search_rejects_bad_images(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    embedder: FakeImageEmbedderClient,
    image: bytes,
    expected: dict[str, str],
) -> None:
    """画像が 1〜10MB の外、JPEG・PNG・WebP でなければ 400（image-embedder は呼ばない）。"""
    response = logged_in.post(search_url(project), json=search_body(library, image=b64(image)))

    assert response.status_code == 400
    assert response.json() == expected
    assert embedder.calls == []
    assert search_logs(db) == []


def test_search_accepts_image_of_max_size(
    logged_in: TestClient,
    project: Project,
    library: ImageLibrary,
    embedder: FakeImageEmbedderClient,
) -> None:
    """ちょうど 10MB の画像は受け付ける。"""
    image = TEST_PNG + b"\x00" * (IMAGE_MAX_BYTES - len(TEST_PNG))

    response = logged_in.post(search_url(project), json=search_body(library, image=b64(image)))

    assert response.status_code == 200, response.text


# ---- 検索：権限 ----


def test_search_requires_login(client: TestClient, project: Project, library: ImageLibrary) -> None:
    response = client.post(search_url(project), json=search_body(library))

    assert response.status_code == 401


def test_search_in_project_not_joined(
    logged_in: TestClient,
    create_project: ProjectFactory,
    library: ImageLibrary,
    db: Session,
    embedder: FakeImageEmbedderClient,
) -> None:
    """参加していないプロジェクトは 404（ライブラリを割り当てていても）。"""
    other = create_project(name="ほかのプロジェクト", image_search=True)
    assign_image_library(db, other, library)

    response = logged_in.post(search_url(other), json=search_body(library))

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND
    assert embedder.calls == []


def test_admin_not_joined_cannot_search(
    client: TestClient,
    admin: User,
    project: Project,
    library: ImageLibrary,
    embedder: FakeImageEmbedderClient,
) -> None:
    """管理者も、参加していなければ 404。"""
    response = client.post(search_url(project), json=search_body(library))

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_search_in_archived_project(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    embedder: FakeImageEmbedderClient,
) -> None:
    project.is_archived = True
    db.commit()

    response = logged_in.post(search_url(project), json=search_body(library))

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_search_when_feature_disabled(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    embedder: FakeImageEmbedderClient,
) -> None:
    """画像検索が無効なら 403（入力が正しくなくても先に 403）。"""
    project.image_search_enabled = False
    db.commit()

    response = logged_in.post(search_url(project), json=search_body(library))
    assert response.status_code == 403
    assert response.json() == FEATURE_DISABLED

    response = logged_in.post(search_url(project), json=search_body(library, mode="other"))
    assert response.status_code == 403
    assert embedder.calls == []


def test_search_with_unavailable_library(
    logged_in: TestClient,
    db: Session,
    project: Project,
    member: User,
    embedder: FakeImageEmbedderClient,
) -> None:
    """割り当てていない・アーカイブした・存在しないライブラリは 400（画像の確認より先）。"""
    not_assigned = make_image_library(db, name="割り当てていない")
    make_library_image(db, not_assigned, member, status="ready")
    archived = make_image_library(db, name="アーカイブ済み", is_archived=True)
    assign_image_library(db, project, archived)

    for library_id in (not_assigned.id, archived.id, 9999):
        response = logged_in.post(
            search_url(project),
            json={"library_id": library_id, "mode": "similar", "image": b64(b"GIF89a")},
        )
        assert response.status_code == 400
        assert response.json() == LIBRARY_NOT_AVAILABLE
    assert embedder.calls == []
    assert search_logs(db) == []


# ---- ライブラリの画像の取得 ----


def image_url(project: Project, image_id: int, kind: str) -> str:
    return f"/api/projects/{project.id}/library-images/{image_id}/{kind}"


def test_get_thumbnail_and_original(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
) -> None:
    """サムネイルは WebP、元の画像は保存した形式で返す。ブラウザに 1 時間持たせる。"""
    image = make_library_image(
        db,
        library,
        member,
        name="photo.jpg",
        data=TEST_JPEG,
        content_type="image/jpeg",
        status="ready",
        thumbnail=b"RIFF-thumb-WEBP",
    )

    response = logged_in.get(image_url(project, image.id, "thumbnail"))
    assert response.status_code == 200
    assert response.content == b"RIFF-thumb-WEBP"
    assert response.headers["content-type"] == "image/webp"
    assert response.headers["cache-control"] == "private, max-age=3600"

    response = logged_in.get(image_url(project, image.id, "original"))
    assert response.status_code == 200
    assert response.content == TEST_JPEG
    assert response.headers["content-type"] == "image/jpeg"
    assert response.headers["cache-control"] == "private, max-age=3600"


@pytest.mark.parametrize("kind", ["thumbnail", "original"])
def test_get_library_image_not_found(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
    kind: str,
) -> None:
    """ready でない画像・割り当てていない・アーカイブしたライブラリの画像・ない画像は 404。"""
    pending = make_library_image(db, library, member, name="pending.png", status="pending")
    error = make_library_image(
        db, library, member, name="error.png", status="error", error_message="失敗"
    )
    not_assigned = make_image_library(db, name="割り当てていない")
    other_image = make_library_image(db, not_assigned, member, name="other.png", status="ready")
    archived = make_image_library(db, name="アーカイブ済み", is_archived=True)
    assign_image_library(db, project, archived)
    archived_image = make_library_image(db, archived, member, name="archived.png", status="ready")

    for image_id in (pending.id, error.id, other_image.id, archived_image.id, 9999):
        response = logged_in.get(image_url(project, image_id, kind))
        assert response.status_code == 404
        assert response.json() == IMAGE_NOT_FOUND


@pytest.mark.parametrize("kind", ["thumbnail", "original"])
def test_get_library_image_permissions(
    client: TestClient,
    db: Session,
    create_project: ProjectFactory,
    create_user: UserFactory,
    add_member: MemberFactory,
    project: Project,
    library: ImageLibrary,
    member: User,
    kind: str,
) -> None:
    """ログインしていなければ 401、参加していなければ 404、画像検索が無効なら 403。"""
    image = make_library_image(db, library, member, status="ready")
    url = image_url(project, image.id, kind)

    assert client.get(url).status_code == 401

    # 参加していないユーザー（同じライブラリを割り当てていても 404）
    create_user(login_id="suzuki", display_name="鈴木")
    login_as(client, "suzuki")
    response = client.get(url)
    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND

    login_as(client, member.login_id)
    project.image_search_enabled = False
    db.commit()
    response = client.get(url)
    assert response.status_code == 403
    assert response.json() == FEATURE_DISABLED

    project.image_search_enabled = True
    project.is_archived = True
    db.commit()
    response = client.get(url)
    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_get_library_image_of_other_project(
    logged_in: TestClient,
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    project: Project,
    member: User,
) -> None:
    """参加しているほかのプロジェクトに割り当てたライブラリの画像も、このプロジェクトでは 404。"""
    other_project = create_project(name="ほかのプロジェクト", image_search=True)
    add_member(other_project, member)
    other_library = make_image_library(db, name="ほかのライブラリ")
    assign_image_library(db, other_project, other_library)
    image = make_library_image(db, other_library, member, status="ready")

    assert logged_in.get(image_url(other_project, image.id, "thumbnail")).status_code == 200
    response = logged_in.get(image_url(project, image.id, "thumbnail"))
    assert response.status_code == 404
    assert response.json() == IMAGE_NOT_FOUND


# ---- 画像ライブラリの画像の一覧（25_api_image_search.md の「11.」） ----


def library_images_url(project: Project, library_id: int) -> str:
    return f"/api/projects/{project.id}/image-libraries/{library_id}/images"


def test_list_library_images_returns_ready_images_in_registered_order(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
) -> None:
    """ready の画像だけを、登録した順（ID の順。名前の順ではない）に返す。操作ログは残さない。"""
    second_name_first = make_library_image(db, library, member, name="b.png", status="ready")
    make_library_image(db, library, member, name="pending.png", status="pending")
    make_library_image(db, library, member, name="error.png", status="error", error_message="失敗")
    first_name_later = make_library_image(db, library, member, name="a.png", status="ready")
    # ほかのライブラリの画像は含めない
    other = make_image_library(db, name="ほかのライブラリ")
    assign_image_library(db, project, other)
    make_library_image(db, other, member, name="other.png", status="ready")
    db.expire_all()
    log_count = len(db.scalars(select(AuditLog)).all())

    response = logged_in.get(library_images_url(project, library.id))

    assert response.status_code == 200, response.text
    body = response.json()
    assert [row["id"] for row in body] == [second_name_first.id, first_name_later.id]
    assert set(body[0]) == {"id", "name", "width", "height", "created_at"}
    assert body[0]["name"] == "b.png"
    assert body[0]["width"] == second_name_first.width
    assert body[0]["height"] == second_name_first.height
    assert body[0]["created_at"] is not None
    db.expire_all()
    assert len(db.scalars(select(AuditLog)).all()) == log_count


def test_list_library_images_empty(
    logged_in: TestClient,
    db: Session,
    project: Project,
    library: ImageLibrary,
    member: User,
) -> None:
    """ready の画像がなければ空の一覧。"""
    make_library_image(db, library, member, name="pending.png", status="pending")

    response = logged_in.get(library_images_url(project, library.id))

    assert response.status_code == 200
    assert response.json() == []


def test_list_library_images_of_unavailable_library(
    logged_in: TestClient,
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    project: Project,
    member: User,
) -> None:
    """割り当てていない・アーカイブした・別のプロジェクトの・ないライブラリは 404。"""
    not_assigned = make_image_library(db, name="割り当てていない")
    make_library_image(db, not_assigned, member, status="ready")
    archived = make_image_library(db, name="アーカイブ済み", is_archived=True)
    assign_image_library(db, project, archived)
    make_library_image(db, archived, member, status="ready")
    # 参加している別のプロジェクトに割り当てたライブラリ
    other_project = create_project(name="ほかのプロジェクト", image_search=True)
    add_member(other_project, member)
    other_library = make_image_library(db, name="ほかのライブラリ")
    assign_image_library(db, other_project, other_library)
    make_library_image(db, other_library, member, status="ready")

    assert logged_in.get(library_images_url(other_project, other_library.id)).status_code == 200
    for library_id in (not_assigned.id, archived.id, other_library.id, 9999):
        response = logged_in.get(library_images_url(project, library_id))
        assert response.status_code == 404
        assert response.json() == LIBRARY_NOT_FOUND


def test_list_library_images_permissions(
    client: TestClient,
    db: Session,
    create_user: UserFactory,
    project: Project,
    library: ImageLibrary,
    member: User,
) -> None:
    """ログインしていなければ 401、参加していなければ 404、画像検索が無効なら 403、
    アーカイブしたプロジェクトは 404。"""
    make_library_image(db, library, member, status="ready")
    url = library_images_url(project, library.id)

    assert client.get(url).status_code == 401

    # 参加していないユーザー（ライブラリを割り当てたプロジェクトでも 404）
    create_user(login_id="suzuki", display_name="鈴木")
    login_as(client, "suzuki")
    response = client.get(url)
    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND

    login_as(client, member.login_id)
    project.image_search_enabled = False
    db.commit()
    response = client.get(url)
    assert response.status_code == 403
    assert response.json() == FEATURE_DISABLED
    # ないライブラリでも、画像検索が無効なら先に 403
    response = client.get(library_images_url(project, 9999))
    assert response.status_code == 403

    project.image_search_enabled = True
    project.is_archived = True
    db.commit()
    response = client.get(url)
    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_admin_not_joined_cannot_list_library_images(
    client: TestClient, admin: User, project: Project, library: ImageLibrary
) -> None:
    """管理者も、参加していなければ 404。"""
    response = client.get(library_images_url(project, library.id))

    assert response.status_code == 404
    assert response.json() == PROJECT_NOT_FOUND


def test_list_library_images_validation(logged_in: TestClient, project: Project) -> None:
    """ライブラリの ID が正しくなければ 422。"""
    for library_id in ("0", "abc"):
        response = logged_in.get(f"/api/projects/{project.id}/image-libraries/{library_id}/images")
        assert response.status_code == 422
