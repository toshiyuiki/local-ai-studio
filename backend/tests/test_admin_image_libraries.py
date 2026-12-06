"""画像ライブラリと画像の管理の API（/api/admin/image-libraries...）のテスト。

25_api_image_search.md の「3.」「7.」「8.」。プロジェクトへの割り当ては
test_project_image_libraries.py で確かめる。
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, inspect, select
from sqlalchemy.orm import Session

import app.services.image_libraries as image_libraries_service
import app.services.library_images as library_images_service
from app.models import AuditLog, ImageLibrary, LibraryImage, User
from app.services.image_files import IMAGE_MAX_BYTES
from tests.conftest import (
    FORBIDDEN,
    JSON_HEADERS,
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
    parse_datetime,
)

LIBRARY_NOT_FOUND = {"detail": "画像ライブラリが見つかりません"}
LIBRARY_NAME_TAKEN = {"detail": "この画像ライブラリ名はすでに使われています"}
IMAGE_NOT_FOUND = {"detail": "画像が見つかりません"}
UNSUPPORTED_IMAGE = {"detail": "登録できるのは JPEG・PNG・WebP の画像だけです"}
IMAGE_TOO_LARGE = {"detail": "画像は 10MB までです"}

URL = "/api/admin/image-libraries"


def _audit_rows(db: Session) -> list[tuple[Any, ...]]:
    """操作ログの行（action・project_id・target_type・target_id・detail）を古い順に返す。"""
    db.expire_all()
    return [
        (row.action, row.project_id, row.target_type, row.target_id, row.detail)
        for row in db.scalars(
            select(AuditLog).where(AuditLog.action != "auth.login").order_by(AuditLog.id)
        )
    ]


# ---- 権限 ----

ENDPOINTS = [
    ("GET", URL, None),
    ("POST", URL, {"name": "キャラクター資料"}),
    ("GET", f"{URL}/1", None),
    ("PATCH", f"{URL}/1", {"name": "キャラクター資料"}),
    ("GET", f"{URL}/1/images", None),
    ("POST", f"{URL}/1/images", {"name": "a.png", "data": b64(TEST_PNG)}),
    ("DELETE", f"{URL}/1/images/1", None),
    ("POST", f"{URL}/1/images/1/retry", {}),
    ("GET", f"{URL}/1/images/1/thumbnail", None),
    ("GET", f"{URL}/1/images/1/original", None),
    ("GET", "/api/admin/projects/1/image-libraries", None),
    ("PUT", "/api/admin/projects/1/image-libraries", {"library_ids": []}),
]


@pytest.mark.parametrize(("method", "path", "body"), ENDPOINTS)
def test_general_user_forbidden(
    client: TestClient,
    db: Session,
    create_user: UserFactory,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    method: str,
    path: str,
    body: dict[str, object] | None,
) -> None:
    """一般ユーザーは、参加しているプロジェクトでも 403（データがあっても変わらない）。"""
    user = create_user()
    project = create_project(image_search=True)
    add_member(project, user)
    library = make_image_library(db)
    make_library_image(db, library, user, status="error")
    login_as(client, "yamada")

    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 403
    assert response.json() == FORBIDDEN
    # 何も変わっていない
    assert db.scalar(select(func.count()).select_from(ImageLibrary)) == 1
    assert db.scalar(select(func.count()).select_from(LibraryImage)) == 1
    db.expire_all()
    assert db.scalars(select(LibraryImage.status)).one() == "error"


@pytest.mark.parametrize(("method", "path", "body"), ENDPOINTS)
def test_not_logged_in(
    client: TestClient, method: str, path: str, body: dict[str, object] | None
) -> None:
    """ログインしていなければ 401。"""
    response = client.request(method, path, json=body, headers=JSON_HEADERS)

    assert response.status_code == 401


# ---- ライブラリの作成 ----


def test_create_image_library(client: TestClient, admin: User, db: Session) -> None:
    """ライブラリを作る。件数は 0。操作ログを記録する。"""
    response = client.post(
        URL, json={"name": "キャラクター資料", "description": "公開済みのキャラクターのイラスト"}
    )

    assert response.status_code == 201
    body = response.json()
    library = db.get(ImageLibrary, body["id"])
    assert library is not None
    assert body == {
        "id": library.id,
        "name": "キャラクター資料",
        "description": "公開済みのキャラクターのイラスト",
        "is_archived": False,
        "image_count": 0,
        "project_count": 0,
        "created_at": body["created_at"],
        "updated_at": body["created_at"],
    }
    assert parse_datetime(body["created_at"]) == library.created_at
    assert _audit_rows(db) == [
        (
            "admin.image_library.create",
            None,
            "image_library",
            library.id,
            {"name": "キャラクター資料", "description": "公開済みのキャラクターのイラスト"},
        )
    ]


def test_create_image_library_description_omitted(client: TestClient, admin: User) -> None:
    """説明を省略したら空。前後の空白は取り除かない。"""
    response = client.post(URL, json={"name": " 資料 "})

    assert response.status_code == 201
    assert response.json()["name"] == " 資料 "
    assert response.json()["description"] == ""


def test_create_image_library_name_taken(client: TestClient, admin: User, db: Session) -> None:
    """名称が使われていれば（アーカイブしたものも含む）409。操作ログは記録しない。"""
    make_image_library(db, name="資料", is_archived=True)

    response = client.post(URL, json={"name": "資料"})

    assert response.status_code == 409
    assert response.json() == LIBRARY_NAME_TAKEN
    assert _audit_rows(db) == []


def test_create_image_library_name_taken_concurrently(
    client: TestClient, admin: User, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """確認のあとに同じ名称が作られても（一意制約の違反）409。"""
    make_image_library(db, name="資料")
    monkeypatch.setattr(image_libraries_service, "_name_taken", lambda *_args, **_kw: False)

    response = client.post(URL, json={"name": "資料"})

    assert response.status_code == 409
    assert response.json() == LIBRARY_NAME_TAKEN


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"name": ""},
        {"name": "a" * 101},
        {"name": "a\x00b"},
        {"name": None},
        {"name": "資料", "description": "a" * 1001},
        {"name": "資料", "description": "a\x00"},
        {"name": "資料", "description": None},
    ],
)
def test_create_image_library_invalid(
    client: TestClient, admin: User, body: dict[str, object]
) -> None:
    """入力の形式が正しくなければ 422。"""
    response = client.post(URL, json=body)

    assert response.status_code == 422


def test_create_image_library_max_length(client: TestClient, admin: User) -> None:
    """名称 100 文字・説明 1000 文字は作れる。"""
    response = client.post(URL, json={"name": "あ" * 100, "description": "い" * 1000})

    assert response.status_code == 201


# ---- ライブラリの一覧・取得 ----


def test_list_image_libraries_with_counts(
    client: TestClient, admin: User, db: Session, create_project: ProjectFactory
) -> None:
    """一覧（アーカイブしたものも含む。ID の順）。画像の数（状態を問わない）と、
    プロジェクトの数（アーカイブしたプロジェクトも含む）を返す。"""
    first = make_image_library(db, name="B")
    second = make_image_library(db, name="A", is_archived=True)
    make_library_image(db, first, admin, name="1.png")
    make_library_image(db, first, admin, name="2.png", status="ready")
    make_library_image(db, first, admin, name="3.png", status="error", error_message="x")
    assign_image_library(db, create_project(name="P1"), first)
    assign_image_library(db, create_project(name="P2", is_archived=True), first)
    assign_image_library(db, create_project(name="P3"), second)

    response = client.get(URL)

    assert response.status_code == 200
    body = response.json()
    assert [
        (item["id"], item["name"], item["is_archived"], item["image_count"], item["project_count"])
        for item in body
    ] == [(first.id, "B", False, 3, 2), (second.id, "A", True, 0, 1)]


def test_list_image_libraries_empty(client: TestClient, admin: User) -> None:
    """ライブラリがなければ空の配列。"""
    response = client.get(URL)

    assert response.status_code == 200
    assert response.json() == []


def test_get_image_library(client: TestClient, admin: User, db: Session) -> None:
    """ライブラリの情報（アーカイブしたものも含む）。"""
    library = make_image_library(db, is_archived=True)
    make_library_image(db, library, admin)

    response = client.get(f"{URL}/{library.id}")

    assert response.status_code == 200
    assert response.json()["is_archived"] is True
    assert response.json()["image_count"] == 1


@pytest.mark.parametrize("library_id", ["999", "0", str(2**63)])
def test_get_image_library_not_found(client: TestClient, admin: User, library_id: str) -> None:
    """ライブラリがなければ 404。ID の範囲の外は 422。"""
    response = client.get(f"{URL}/{library_id}")

    if library_id == "999":
        assert response.status_code == 404
        assert response.json() == LIBRARY_NOT_FOUND
    else:
        assert response.status_code == 422


# ---- ライブラリの変更 ----


def test_update_image_library(client: TestClient, admin: User, db: Session) -> None:
    """名称・説明・アーカイブを変える。変えた項目と新しい値を操作ログに記録する。"""
    library = make_image_library(db, name="旧", description="旧の説明")
    make_library_image(db, library, admin)

    response = client.patch(
        f"{URL}/{library.id}",
        json={"name": "新", "description": "旧の説明", "is_archived": True},
    )

    assert response.status_code == 200
    body = response.json()
    assert (body["name"], body["description"], body["is_archived"]) == ("新", "旧の説明", True)
    assert body["image_count"] == 1
    assert parse_datetime(body["updated_at"]) > parse_datetime(body["created_at"])
    assert _audit_rows(db) == [
        (
            "admin.image_library.update",
            None,
            "image_library",
            library.id,
            {"name": "新", "is_archived": True},
        )
    ]


def test_update_image_library_unchanged(client: TestClient, admin: User, db: Session) -> None:
    """何も送らなければ updated_at を変えない。値が変わらなければ操作ログを記録しない。"""
    library = make_image_library(db, name="資料")

    empty = client.patch(f"{URL}/{library.id}", json={})
    same = client.patch(f"{URL}/{library.id}", json={"name": "資料"})

    assert empty.status_code == 200
    assert parse_datetime(empty.json()["updated_at"]) == library.updated_at
    assert same.status_code == 200
    assert _audit_rows(db) == []


def test_update_image_library_name_taken(client: TestClient, admin: User, db: Session) -> None:
    """ほかのライブラリの名称なら 409。自分と同じ名称はよい。"""
    make_image_library(db, name="使用中", is_archived=True)
    library = make_image_library(db, name="変更する")

    taken = client.patch(f"{URL}/{library.id}", json={"name": "使用中"})
    same = client.patch(f"{URL}/{library.id}", json={"name": "変更する"})

    assert taken.status_code == 409
    assert taken.json() == LIBRARY_NAME_TAKEN
    assert same.status_code == 200


@pytest.mark.parametrize(
    "body",
    [
        {"name": None},
        {"name": ""},
        {"description": None},
        {"description": "a" * 1001},
        {"is_archived": None},
    ],
)
def test_update_image_library_invalid(
    client: TestClient, admin: User, db: Session, body: dict[str, object]
) -> None:
    """入力の形式が正しくなければ 422（null も送れない）。"""
    library = make_image_library(db)

    response = client.patch(f"{URL}/{library.id}", json=body)

    assert response.status_code == 422


def test_update_image_library_not_found(client: TestClient, admin: User) -> None:
    """ライブラリがなければ 404。"""
    response = client.patch(f"{URL}/999", json={"name": "a"})

    assert response.status_code == 404
    assert response.json() == LIBRARY_NOT_FOUND


# ---- 画像の登録 ----


def test_create_image(client: TestClient, admin: User, db: Session) -> None:
    """画像を pending で登録し、画像の情報を返す。バイト列はそのまま保存する。

    操作ログを記録する。
    """
    library = make_image_library(db)

    response = client.post(
        f"{URL}/{library.id}/images", json={"name": "chara_01.png", "data": b64(TEST_PNG)}
    )

    assert response.status_code == 201
    body = response.json()
    image = db.get(LibraryImage, body["id"])
    assert image is not None
    assert body == {
        "id": image.id,
        "name": "chara_01.png",
        "content_type": "image/png",
        "byte_size": len(TEST_PNG),
        "width": None,
        "height": None,
        "status": "pending",
        "error_message": None,
        "created_at": body["created_at"],
        "updated_at": body["created_at"],
    }
    assert image.data == TEST_PNG
    assert image.library_id == library.id
    assert image.created_by == admin.id
    assert _audit_rows(db) == [
        (
            "admin.library_image.create",
            None,
            "library_image",
            image.id,
            {"library_id": library.id, "name": "chara_01.png"},
        )
    ]


@pytest.mark.parametrize(
    ("name", "data", "content_type"),
    [
        ("a.jpg", TEST_JPEG, "image/jpeg"),
        ("a.JPEG", TEST_JPEG, "image/jpeg"),
        ("a.Png", TEST_PNG, "image/png"),
        ("a.webp", TEST_WEBP, "image/webp"),
        # 拡張子と中身が違っていても、中身の形式で保存する
        ("a.png", TEST_JPEG, "image/jpeg"),
        ("a.jpg", TEST_WEBP, "image/webp"),
    ],
)
def test_create_image_content_type(
    client: TestClient, admin: User, db: Session, name: str, data: bytes, content_type: str
) -> None:
    """形式はバイト列の先頭で決める。"""
    library = make_image_library(db)

    response = client.post(f"{URL}/{library.id}/images", json={"name": name, "data": b64(data)})

    assert response.status_code == 201
    assert response.json()["content_type"] == content_type


@pytest.mark.parametrize(
    ("name", "data", "expected"),
    [
        ("a.gif", TEST_PNG, UNSUPPORTED_IMAGE),
        ("a.avif", TEST_PNG, UNSUPPORTED_IMAGE),
        ("png", TEST_PNG, UNSUPPORTED_IMAGE),
        ("a.png", b"GIF89a....", UNSUPPORTED_IMAGE),
        ("a.png", b"", IMAGE_TOO_LARGE),
        ("a.png", TEST_PNG + b"\x00" * (IMAGE_MAX_BYTES - len(TEST_PNG) + 1), IMAGE_TOO_LARGE),
        # 名前の確認が先
        ("a.gif", b"", UNSUPPORTED_IMAGE),
        # 大きさの確認が、中身の形式の確認より先
        ("a.png", b"G" * (IMAGE_MAX_BYTES + 1), IMAGE_TOO_LARGE),
    ],
    ids=[
        "gif-name",
        "avif-name",
        "no-extension",
        "gif-content",
        "empty",
        "too-large",
        "name-first",
        "size-before-content",
    ],
)
def test_create_image_rejected(
    client: TestClient,
    admin: User,
    db: Session,
    name: str,
    data: bytes,
    expected: dict[str, str],
) -> None:
    """形式・大きさが違えば 400。保存も操作ログの記録もしない。"""
    library = make_image_library(db)

    response = client.post(f"{URL}/{library.id}/images", json={"name": name, "data": b64(data)})

    assert response.status_code == 400
    assert response.json() == expected
    assert db.scalar(select(func.count()).select_from(LibraryImage)) == 0
    assert _audit_rows(db) == []


def test_create_image_max_size(client: TestClient, admin: User, db: Session) -> None:
    """10MB ちょうどは登録できる。"""
    library = make_image_library(db)
    data = TEST_PNG + b"\x00" * (IMAGE_MAX_BYTES - len(TEST_PNG))

    response = client.post(f"{URL}/{library.id}/images", json={"name": "a.png", "data": b64(data)})

    assert response.status_code == 201
    assert response.json()["byte_size"] == IMAGE_MAX_BYTES


@pytest.mark.parametrize(
    "body",
    [
        {"name": "a.png"},
        {"data": b64(TEST_PNG)},
        {"name": "", "data": b64(TEST_PNG)},
        {"name": "a" * 197 + ".png", "data": b64(TEST_PNG)},
        {"name": "dir/a.png", "data": b64(TEST_PNG)},
        {"name": "dir\\a.png", "data": b64(TEST_PNG)},
        {"name": "a\x00.png", "data": b64(TEST_PNG)},
        {"name": None, "data": b64(TEST_PNG)},
        {"name": "a.png", "data": None},
        # 正しくない base64（パディングがない・base64 でない文字・改行・data: の形）
        {"name": "a.png", "data": b64(TEST_PNG).rstrip("=")},
        {"name": "a.png", "data": "!!!!"},
        {"name": "a.png", "data": b64(TEST_PNG)[:8] + "\n" + b64(TEST_PNG)[8:]},
        {"name": "a.png", "data": "data:image/png;base64," + b64(TEST_PNG)},
    ],
)
def test_create_image_invalid(
    client: TestClient, admin: User, db: Session, body: dict[str, object]
) -> None:
    """入力の形式が正しくなければ 422。"""
    library = make_image_library(db)

    response = client.post(f"{URL}/{library.id}/images", json=body)

    assert response.status_code == 422


def test_create_image_max_name_length(client: TestClient, admin: User, db: Session) -> None:
    """名前 200 文字は登録できる。"""
    library = make_image_library(db)

    response = client.post(
        f"{URL}/{library.id}/images", json={"name": "a" * 196 + ".png", "data": b64(TEST_PNG)}
    )

    assert response.status_code == 201


def test_create_image_name_taken(client: TestClient, admin: User, db: Session) -> None:
    """同じライブラリに同じ名前の画像があれば 409。ほかのライブラリならよい。"""
    library = make_image_library(db)
    other = make_image_library(db, name="ほか")
    make_library_image(db, library, admin, name="a.png")

    taken = client.post(f"{URL}/{library.id}/images", json={"name": "a.png", "data": b64(TEST_PNG)})
    other_library = client.post(
        f"{URL}/{other.id}/images", json={"name": "a.png", "data": b64(TEST_PNG)}
    )

    assert taken.status_code == 409
    assert taken.json() == {"detail": "同じ名前の画像がすでにあります"}
    assert other_library.status_code == 201


def test_create_image_limit(
    client: TestClient, admin: User, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """ライブラリの画像が上限（1,000 枚）に達していたら 409。上限は状態を問わずに数える。"""
    monkeypatch.setattr(library_images_service, "LIBRARY_IMAGES_MAX_COUNT", 2)
    library = make_image_library(db)
    other = make_image_library(db, name="ほか")
    make_library_image(db, library, admin, name="1.png")
    make_library_image(db, library, admin, name="2.png", status="error", error_message="x")

    full = client.post(f"{URL}/{library.id}/images", json={"name": "3.png", "data": b64(TEST_PNG)})
    other_library = client.post(
        f"{URL}/{other.id}/images", json={"name": "3.png", "data": b64(TEST_PNG)}
    )

    assert full.status_code == 409
    assert full.json() == {"detail": "1 つの画像ライブラリに登録できる画像は 1,000 枚までです"}
    assert other_library.status_code == 201


def test_library_images_max_count() -> None:
    """1つのライブラリに登録できる画像は 1,000 枚。"""
    assert library_images_service.LIBRARY_IMAGES_MAX_COUNT == 1000


def test_create_image_archived_library(client: TestClient, admin: User, db: Session) -> None:
    """アーカイブしたライブラリにも登録できる。"""
    library = make_image_library(db, is_archived=True)

    response = client.post(
        f"{URL}/{library.id}/images", json={"name": "a.png", "data": b64(TEST_PNG)}
    )

    assert response.status_code == 201


def test_create_image_library_not_found(client: TestClient, admin: User) -> None:
    """ライブラリがなければ 404。"""
    response = client.post(f"{URL}/999/images", json={"name": "a.png", "data": b64(TEST_PNG)})

    assert response.status_code == 404
    assert response.json() == LIBRARY_NOT_FOUND


def test_create_image_requires_json(client: TestClient, admin: User, db: Session) -> None:
    """multipart では送れない（CSRF 対策の 415）。"""
    library = make_image_library(db)

    response = client.post(
        f"{URL}/{library.id}/images", files={"file": ("a.png", TEST_PNG, "image/png")}
    )

    assert response.status_code == 415


# ---- 画像の一覧 ----


def test_list_images(client: TestClient, admin: User, db: Session) -> None:
    """ライブラリの画像を登録した順に返す。ほかのライブラリの画像は含めない。"""
    library = make_image_library(db)
    other = make_image_library(db, name="ほか")
    first = make_library_image(db, library, admin, name="b.png", status="ready")
    second = make_library_image(
        db,
        library,
        admin,
        name="a.jpg",
        data=TEST_JPEG,
        content_type="image/jpeg",
        status="error",
        error_message="画像として読み込めませんでした",
    )
    make_library_image(db, other, admin, name="c.png")

    response = client.get(f"{URL}/{library.id}/images")

    assert response.status_code == 200
    body = response.json()
    assert [item["id"] for item in body] == [first.id, second.id]
    assert body[0] == {
        "id": first.id,
        "name": "b.png",
        "content_type": "image/png",
        "byte_size": len(TEST_PNG),
        "width": 1200,
        "height": 1600,
        "status": "ready",
        "error_message": None,
        "created_at": body[0]["created_at"],
        "updated_at": body[0]["updated_at"],
    }
    assert body[1]["status"] == "error"
    assert body[1]["error_message"] == "画像として読み込めませんでした"
    assert body[1]["width"] is None


def test_list_images_library_not_found(client: TestClient, admin: User) -> None:
    """ライブラリがなければ 404。"""
    response = client.get(f"{URL}/999/images")

    assert response.status_code == 404
    assert response.json() == LIBRARY_NOT_FOUND


# ---- 画像の削除 ----


@pytest.mark.parametrize("status", ["pending", "processing", "ready", "error"])
def test_delete_image(client: TestClient, admin: User, db: Session, status: str) -> None:
    """どの状態の画像も削除できる（行を削除する）。操作ログを記録する。"""
    library = make_image_library(db)
    image = make_library_image(db, library, admin, status=status, error_message=None)
    image_id = image.id

    response = client.delete(f"{URL}/{library.id}/images/{image_id}", headers=JSON_HEADERS)

    assert response.status_code == 204
    db.expire_all()
    assert db.get(LibraryImage, image_id) is None
    assert _audit_rows(db) == [
        (
            "admin.library_image.delete",
            None,
            "library_image",
            image_id,
            {"library_id": library.id, "name": "chara_01.png"},
        )
    ]


def test_delete_image_not_found(client: TestClient, admin: User, db: Session) -> None:
    """画像がない・ほかのライブラリの画像なら 404。ライブラリがなければライブラリの 404。"""
    library = make_image_library(db)
    other = make_image_library(db, name="ほか")
    image = make_library_image(db, other, admin)

    other_library = client.delete(f"{URL}/{library.id}/images/{image.id}", headers=JSON_HEADERS)
    missing = client.delete(f"{URL}/{library.id}/images/999", headers=JSON_HEADERS)
    no_library = client.delete(f"{URL}/999/images/{image.id}", headers=JSON_HEADERS)

    assert other_library.status_code == 404
    assert other_library.json() == IMAGE_NOT_FOUND
    assert missing.json() == IMAGE_NOT_FOUND
    assert no_library.status_code == 404
    assert no_library.json() == LIBRARY_NOT_FOUND
    db.expire_all()
    assert db.get(LibraryImage, image.id) is not None
    assert _audit_rows(db) == []


# ---- やり直し ----


def test_retry_image(client: TestClient, admin: User, db: Session) -> None:
    """error の画像を pending に戻し、error_message を空にする。操作ログを記録する。"""
    library = make_image_library(db)
    image = make_library_image(
        db, library, admin, status="error", error_message="画像の特徴を作れませんでした"
    )
    image.updated_at = datetime.now(UTC) - timedelta(hours=1)
    db.commit()

    response = client.post(f"{URL}/{library.id}/images/{image.id}/retry", json={})

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "pending"
    assert body["error_message"] is None
    assert parse_datetime(body["updated_at"]) > image.updated_at
    assert _audit_rows(db) == [
        ("admin.library_image.retry", None, "library_image", image.id, {"library_id": library.id})
    ]


@pytest.mark.parametrize("status", ["pending", "processing", "ready"])
def test_retry_image_not_error(client: TestClient, admin: User, db: Session, status: str) -> None:
    """error 以外の画像なら 409。操作ログは記録しない。"""
    library = make_image_library(db)
    image = make_library_image(db, library, admin, status=status)

    response = client.post(f"{URL}/{library.id}/images/{image.id}/retry", json={})

    assert response.status_code == 409
    assert response.json() == {"detail": "エラーになった画像だけやり直せます"}
    assert _audit_rows(db) == []


def test_retry_image_not_found(client: TestClient, admin: User, db: Session) -> None:
    """画像がない・ほかのライブラリの画像なら 404。"""
    library = make_image_library(db)
    other = make_image_library(db, name="ほか")
    image = make_library_image(db, other, admin, status="error", error_message="x")

    response = client.post(f"{URL}/{library.id}/images/{image.id}/retry", json={})

    assert response.status_code == 404
    assert response.json() == IMAGE_NOT_FOUND


def test_retry_image_deleted_concurrently(client: TestClient, admin: User, db: Session) -> None:
    """確かめたあとに削除されていたら 404（サービスの関数を直接呼んで確かめる）。"""
    library = make_image_library(db)
    image = make_library_image(db, library, admin, status="error", error_message="x")
    db.delete(image)
    db.commit()

    with pytest.raises(library_images_service.LibraryImageNotFoundError):
        library_images_service.retry_image(db, admin, image)


# ---- サムネイル・元の画像 ----


def test_get_thumbnail(client: TestClient, admin: User, db: Session) -> None:
    """ready の画像のサムネイルを WebP で返す。ブラウザに 1 時間持たせる。"""
    library = make_image_library(db)
    image = make_library_image(db, library, admin, status="ready", thumbnail=b"RIFFxxxxWEBPthumb")

    response = client.get(f"{URL}/{library.id}/images/{image.id}/thumbnail")

    assert response.status_code == 200
    assert response.content == b"RIFFxxxxWEBPthumb"
    assert response.headers["content-type"] == "image/webp"
    assert response.headers["cache-control"] == "private, max-age=3600"


@pytest.mark.parametrize("status", ["pending", "processing", "error"])
def test_get_thumbnail_not_ready(client: TestClient, admin: User, db: Session, status: str) -> None:
    """ready でない画像のサムネイルは 404。"""
    library = make_image_library(db)
    image = make_library_image(db, library, admin, status=status)

    response = client.get(f"{URL}/{library.id}/images/{image.id}/thumbnail")

    assert response.status_code == 404
    assert response.json() == IMAGE_NOT_FOUND


@pytest.mark.parametrize(
    ("data", "content_type"),
    [(TEST_PNG, "image/png"), (TEST_JPEG, "image/jpeg"), (TEST_WEBP, "image/webp")],
)
def test_get_original(
    client: TestClient, admin: User, db: Session, data: bytes, content_type: str
) -> None:
    """元の画像を、保存した形式で返す（状態を問わない）。"""
    library = make_image_library(db)
    image = make_library_image(db, library, admin, data=data, content_type=content_type)

    response = client.get(f"{URL}/{library.id}/images/{image.id}/original")

    assert response.status_code == 200
    assert response.content == data
    assert response.headers["content-type"] == content_type
    assert response.headers["cache-control"] == "private, max-age=3600"


@pytest.mark.parametrize("kind", ["thumbnail", "original"])
def test_get_image_content_not_found(
    client: TestClient, admin: User, db: Session, kind: str
) -> None:
    """画像がない・ほかのライブラリの画像なら 404。ライブラリがなければライブラリの 404。"""
    library = make_image_library(db)
    other = make_image_library(db, name="ほか")
    image = make_library_image(db, other, admin, status="ready")

    other_library = client.get(f"{URL}/{library.id}/images/{image.id}/{kind}")
    missing = client.get(f"{URL}/{library.id}/images/999/{kind}")
    no_library = client.get(f"{URL}/999/images/{image.id}/{kind}")

    assert other_library.status_code == 404
    assert other_library.json() == IMAGE_NOT_FOUND
    assert missing.json() == IMAGE_NOT_FOUND
    assert no_library.json() == LIBRARY_NOT_FOUND


def test_list_images_does_not_load_large_columns(admin: User, db: Session) -> None:
    """一覧では、元の画像・サムネイル・特徴の列を読まない（35_data_image_search.md）。"""
    library = make_image_library(db)
    make_library_image(db, library, admin, status="ready")
    db.expunge_all()

    images = library_images_service.list_images(db, library.id)

    unloaded = inspect(images[0]).unloaded
    assert {"data", "thumbnail", "character_embedding", "similar_embedding"} <= unloaded
