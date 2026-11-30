"""認証の API（/api/auth/...）と、require_admin のテスト。"""

from datetime import UTC, datetime, timedelta

import httpx2
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import CurrentAdmin
from app.core.security import hash_session_token, verify_password
from app.models import User, UserSession
from app.services import auth as auth_service
from tests.conftest import JSON_HEADERS, TEST_PASSWORD, UserFactory

LOGIN_FAILED = {"detail": "ログイン ID またはパスワードが違います"}
NOT_AUTHENTICATED = {"detail": "ログインしてください"}


def _login(
    client: TestClient, login_id: str = "yamada", password: str = TEST_PASSWORD
) -> httpx2.Response:
    return client.post("/api/auth/login", json={"login_id": login_id, "password": password})


def _session_count(db: Session, user_id: int | None = None) -> int:
    query = select(func.count()).select_from(UserSession)
    if user_id is not None:
        query = query.where(UserSession.user_id == user_id)
    db.expire_all()
    return db.scalar(query) or 0


# ---- ログイン ----


def test_login_success(client: TestClient, db: Session, create_user: UserFactory) -> None:
    """ログインに成功すると、Cookie を設定し、自分の情報（me と同じ形）を返す。"""
    user = create_user(role="admin", display_name="管理者", login_id="admin")

    response = _login(client, "admin")

    assert response.status_code == 200
    assert response.json() == {
        "user": {"id": user.id, "login_id": "admin", "display_name": "管理者", "role": "admin"},
        "projects": [],
    }
    # Cookie の属性
    set_cookie = response.headers["set-cookie"]
    assert set_cookie.startswith("las_session=")
    lowered = set_cookie.lower()
    assert "httponly" in lowered
    assert "samesite=lax" in lowered
    assert "path=/" in lowered
    assert f"max-age={7 * 24 * 60 * 60}" in lowered
    assert "secure" not in lowered

    # DB にはセッションの ID のハッシュ値だけを保存する
    token = response.cookies["las_session"]
    saved = db.get(UserSession, hash_session_token(token))
    assert saved is not None
    assert saved.user_id == user.id
    assert saved.expires_at - saved.created_at == timedelta(days=7)
    assert db.get(UserSession, token) is None

    # me と同じ形
    assert client.get("/api/auth/me").json() == response.json()


def test_login_wrong_password(client: TestClient, create_user: UserFactory) -> None:
    """パスワードが違うときは 401。"""
    create_user()

    response = _login(client, password="wrong-password")

    assert response.status_code == 401
    assert response.json() == LOGIN_FAILED
    assert "set-cookie" not in response.headers


def test_login_unknown_login_id(client: TestClient, create_user: UserFactory) -> None:
    """ログイン ID がないときも、同じ 401。"""
    create_user()

    response = _login(client, login_id="nobody")

    assert response.status_code == 401
    assert response.json() == LOGIN_FAILED


def test_login_login_id_with_nul(client: TestClient, create_user: UserFactory) -> None:
    """ログイン ID に NUL 文字があっても 500 にせず、同じ 401（DB に問い合わせない）。"""
    create_user()

    response = _login(client, login_id="yam\x00ada")

    assert response.status_code == 401
    assert response.json() == LOGIN_FAILED


def test_login_inactive_user(client: TestClient, create_user: UserFactory) -> None:
    """無効なユーザーは、パスワードが正しくても同じ 401。"""
    create_user(is_active=False)

    response = _login(client)

    assert response.status_code == 401
    assert response.json() == LOGIN_FAILED


def test_login_missing_field(client: TestClient) -> None:
    """項目が足りないときは 422。"""
    response = client.post("/api/auth/login", json={"login_id": "yamada"})

    assert response.status_code == 422


def test_login_deletes_old_session(
    client: TestClient, db: Session, create_user: UserFactory
) -> None:
    """ログインすると、リクエストに付いていた古いセッションを削除する。"""
    user = create_user()
    old_token = _login(client).cookies["las_session"]

    response = _login(client)

    assert response.status_code == 200
    new_token = response.cookies["las_session"]
    assert new_token != old_token
    db.expire_all()
    assert db.get(UserSession, hash_session_token(old_token)) is None
    assert db.get(UserSession, hash_session_token(new_token)) is not None
    assert _session_count(db, user.id) == 1


# ---- 自分の情報 ----


def test_me_not_logged_in(client: TestClient) -> None:
    """ログインしていないときは 401。"""
    response = client.get("/api/auth/me")

    assert response.status_code == 401
    assert response.json() == NOT_AUTHENTICATED


def test_me_unknown_session(client: TestClient) -> None:
    """DB にないセッションの ID は 401。"""
    client.cookies.set("las_session", "unknown-token")

    response = client.get("/api/auth/me")

    assert response.status_code == 401
    assert response.json() == NOT_AUTHENTICATED


def test_me_projects_empty(client: TestClient, create_user: UserFactory) -> None:
    """projects は、この時点では空の配列。"""
    user = create_user()
    _login(client)

    response = client.get("/api/auth/me")

    assert response.status_code == 200
    assert response.json() == {
        "user": {"id": user.id, "login_id": "yamada", "display_name": "山田", "role": "user"},
        "projects": [],
    }


def test_me_expired_session(client: TestClient, db: Session, create_user: UserFactory) -> None:
    """期限切れのセッションは 401 になり、行も削除される。"""
    user = create_user()
    token = "expired-token"
    past = datetime.now(UTC) - timedelta(days=8)
    db.add(
        UserSession(
            id=hash_session_token(token),
            user_id=user.id,
            created_at=past,
            expires_at=past + timedelta(days=7),
        )
    )
    db.commit()
    client.cookies.set("las_session", token)

    response = client.get("/api/auth/me")

    assert response.status_code == 401
    assert response.json() == NOT_AUTHENTICATED
    assert _session_count(db) == 0


def test_me_inactive_user(client: TestClient, db: Session, create_user: UserFactory) -> None:
    """ログイン中にユーザーが無効になったら 401。セッションの行も削除する。"""
    user = create_user()
    _login(client)
    user.is_active = False
    db.commit()

    response = client.get("/api/auth/me")

    assert response.status_code == 401
    assert response.json() == NOT_AUTHENTICATED
    assert _session_count(db) == 0


# ---- ログアウト ----


def test_logout(client: TestClient, db: Session, create_user: UserFactory) -> None:
    """ログアウトすると、セッションの行と Cookie が消える。"""
    create_user()
    _login(client)
    assert _session_count(db) == 1

    response = client.post("/api/auth/logout", headers=JSON_HEADERS)

    assert response.status_code == 204
    assert _session_count(db) == 0
    set_cookie = response.headers["set-cookie"].lower()
    assert set_cookie.startswith("las_session=")
    assert "max-age=0" in set_cookie
    assert "path=/" in set_cookie
    assert "las_session" not in client.cookies
    assert client.get("/api/auth/me").status_code == 401


def test_logout_not_logged_in(client: TestClient) -> None:
    """ログインしていなくても 204。"""
    response = client.post("/api/auth/logout", headers=JSON_HEADERS)

    assert response.status_code == 204


# ---- パスワードの変更 ----


def test_change_password(client: TestClient, db: Session, create_user: UserFactory) -> None:
    """パスワードを変更すると、ほかのセッションだけが消える。"""
    user = create_user()
    current_token = _login(client).cookies["las_session"]
    # 同じユーザーの、ほかの端末のセッション
    other_token = auth_service.create_session(db, user)
    db.commit()
    # ほかのユーザーのセッションは消えない
    other_user = create_user(login_id="sato")
    auth_service.create_session(db, other_user)
    db.commit()

    response = client.put(
        "/api/auth/password",
        json={"current_password": TEST_PASSWORD, "new_password": "new-password-5678"},
    )

    assert response.status_code == 204
    db.expire_all()
    assert db.get(UserSession, hash_session_token(current_token)) is not None
    assert db.get(UserSession, hash_session_token(other_token)) is None
    assert _session_count(db, other_user.id) == 1
    saved = db.get(User, user.id)
    assert saved is not None
    assert verify_password(saved.password_hash, "new-password-5678")
    # 今のセッションは使い続けられる
    assert client.get("/api/auth/me").status_code == 200
    # 新しいパスワードでログインできる
    assert _login(client, password="new-password-5678").status_code == 200


def test_change_password_wrong_current(
    client: TestClient, db: Session, create_user: UserFactory
) -> None:
    """今のパスワードが違うときは 400。パスワードは変わらない。"""
    user = create_user()
    _login(client)

    response = client.put(
        "/api/auth/password",
        json={"current_password": "wrong-password", "new_password": "new-password-5678"},
    )

    assert response.status_code == 400
    assert response.json() == {"detail": "今のパスワードが違います"}
    db.expire_all()
    saved = db.get(User, user.id)
    assert saved is not None
    assert verify_password(saved.password_hash, TEST_PASSWORD)


def test_change_password_length(client: TestClient, create_user: UserFactory) -> None:
    """新しいパスワードが 8〜128 文字でなければ 422。境界の値は通る。"""
    create_user()
    _login(client)

    def change(current: str, new: str) -> int:
        return client.put(
            "/api/auth/password", json={"current_password": current, "new_password": new}
        ).status_code

    assert change(TEST_PASSWORD, "a" * 7) == 422
    assert change(TEST_PASSWORD, "a" * 129) == 422
    assert change(TEST_PASSWORD, "a" * 8) == 204
    assert change("a" * 8, "b" * 128) == 204


def test_change_password_not_logged_in(client: TestClient) -> None:
    """ログインしていないときは 401。"""
    response = client.put(
        "/api/auth/password",
        json={"current_password": TEST_PASSWORD, "new_password": "new-password-5678"},
    )

    assert response.status_code == 401
    assert response.json() == NOT_AUTHENTICATED


# ---- require_admin ----


def _admin_only_client() -> TestClient:
    """require_admin を使う API だけを持つ、テスト用のアプリ。"""
    test_app = FastAPI()

    @test_app.get("/admin-only")
    def admin_only(user: CurrentAdmin) -> dict[str, str]:
        return {"login_id": user.login_id}

    return TestClient(test_app)


def _login_cookie(client: TestClient, login_id: str) -> str:
    response = client.post(
        "/api/auth/login", json={"login_id": login_id, "password": TEST_PASSWORD}
    )
    assert response.status_code == 200
    return response.cookies["las_session"]


def test_require_admin_rejects_user(client: TestClient, create_user: UserFactory) -> None:
    """一般ユーザーは 403。"""
    create_user(login_id="yamada", role="user")
    token = _login_cookie(client, "yamada")

    with _admin_only_client() as admin_client:
        admin_client.cookies.set("las_session", token)
        response = admin_client.get("/admin-only")

    assert response.status_code == 403
    assert response.json() == {"detail": "この操作をする権限がありません"}


def test_require_admin_allows_admin(client: TestClient, create_user: UserFactory) -> None:
    """管理者は通る。"""
    create_user(login_id="admin", role="admin")
    token = _login_cookie(client, "admin")

    with _admin_only_client() as admin_client:
        admin_client.cookies.set("las_session", token)
        response = admin_client.get("/admin-only")

    assert response.status_code == 200
    assert response.json() == {"login_id": "admin"}


def test_require_admin_not_logged_in() -> None:
    """ログインしていなければ 401。"""
    with _admin_only_client() as admin_client:
        response = admin_client.get("/admin-only")

    assert response.status_code == 401
