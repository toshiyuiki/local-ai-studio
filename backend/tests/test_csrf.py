"""状態を変える API の Content-Type の確認（CSRF 対策）のテスト。"""

from fastapi.testclient import TestClient

from tests.conftest import TEST_PASSWORD, UserFactory

UNSUPPORTED = {"detail": "Content-Type は application/json にしてください"}


def test_post_without_content_type(client: TestClient) -> None:
    """Content-Type のない POST は 415（本文のないログアウトも同じ）。"""
    response = client.post("/api/auth/logout")

    assert response.status_code == 415
    assert response.json() == UNSUPPORTED


def test_login_form_post(client: TestClient, create_user: UserFactory) -> None:
    """フォームの形式（ほかのサイトから送れる形式）のログインは 415。"""
    create_user()

    response = client.post(
        "/api/auth/login", data={"login_id": "yamada", "password": TEST_PASSWORD}
    )

    assert response.status_code == 415
    assert response.json() == UNSUPPORTED
    assert "set-cookie" not in response.headers


def test_text_plain_put(client: TestClient) -> None:
    """text/plain の PUT は 415。"""
    response = client.put(
        "/api/auth/password",
        content='{"current_password": "x", "new_password": "y"}',
        headers={"Content-Type": "text/plain"},
    )

    assert response.status_code == 415


def test_patch_and_delete_without_content_type(client: TestClient) -> None:
    """PATCH・DELETE も確かめる（ルーティングより前に確かめるため、まだない API でも 415）。"""
    assert client.patch("/api/admin/users/1").status_code == 415
    assert client.delete("/api/admin/projects/1/members/1").status_code == 415


def test_json_with_charset(client: TestClient, create_user: UserFactory) -> None:
    """application/json で始まる Content-Type（charset 付き）は受け付ける。"""
    create_user()

    response = client.post(
        "/api/auth/login",
        content=f'{{"login_id": "yamada", "password": "{TEST_PASSWORD}"}}',
        headers={"Content-Type": "application/json; charset=utf-8"},
    )

    assert response.status_code == 200


def test_get_is_not_checked(client: TestClient) -> None:
    """GET は確かめない。"""
    assert client.get("/api/health").status_code == 200
