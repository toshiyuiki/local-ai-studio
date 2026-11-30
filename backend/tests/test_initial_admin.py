"""最初の管理者の作成のテスト。"""

import logging

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

import app.main as main_module
from app.core.config import Settings, get_settings
from app.core.security import verify_password
from app.models import User
from app.services.initial_admin import create_initial_admin
from tests.conftest import UserFactory


def _user_count(db: Session) -> int:
    db.expire_all()
    return db.scalar(select(func.count()).select_from(User)) or 0


# ---- 最初の管理者 ----


def test_create_initial_admin(db: Session) -> None:
    """ユーザーが0人なら、管理者を作る。"""
    user = create_initial_admin(db, "admin", "change-me-admin")

    assert user is not None
    saved = db.scalars(select(User)).one()
    assert saved.login_id == "admin"
    assert saved.display_name == "管理者"
    assert saved.role == "admin"
    assert saved.is_active is True
    assert verify_password(saved.password_hash, "change-me-admin")
    assert saved.created_at == saved.updated_at


def test_create_initial_admin_when_users_exist(db: Session, create_user: UserFactory) -> None:
    """ユーザーが1人以上いれば、何もしない。"""
    create_user()

    user = create_initial_admin(db, "admin", "change-me-admin")

    assert user is None
    assert _user_count(db) == 1


@pytest.mark.parametrize(
    ("login_id", "password"),
    [(None, "change-me-admin"), ("admin", None), ("", "change-me-admin"), ("admin", "")],
)
def test_create_initial_admin_not_configured(
    db: Session, caplog: pytest.LogCaptureFixture, login_id: str | None, password: str | None
) -> None:
    """値が未設定（空文字も含む）なら、警告を出して作らない。"""
    with caplog.at_level(logging.WARNING, logger="app.services.initial_admin"):
        user = create_initial_admin(db, login_id, password)

    assert user is None
    assert _user_count(db) == 0
    assert any(record.levelno == logging.WARNING for record in caplog.records)


@pytest.mark.parametrize(
    ("login_id", "password"),
    [
        ("ad", "change-me-admin"),  # ログイン ID が短い
        ("a" * 33, "change-me-admin"),  # ログイン ID が長い
        ("Admin", "change-me-admin"),  # 大文字
        ("admin!", "change-me-admin"),  # 使えない記号
        ("admin", "a" * 7),  # パスワードが短い
        ("admin", "a" * 129),  # パスワードが長い
    ],
)
def test_create_initial_admin_invalid(
    db: Session, caplog: pytest.LogCaptureFixture, login_id: str, password: str
) -> None:
    """ログイン ID・パスワードが規則に合わなければ、エラーを出して作らない。"""
    with caplog.at_level(logging.ERROR, logger="app.services.initial_admin"):
        user = create_initial_admin(db, login_id, password)

    assert user is None
    assert _user_count(db) == 0
    assert any(record.levelno == logging.ERROR for record in caplog.records)
    # パスワードはログに出さない
    assert all(password not in record.getMessage() for record in caplog.records)


def test_create_initial_admin_boundary(db: Session) -> None:
    """規則の境界の値（ログイン ID 3文字・記号、パスワード 128 文字）は作れる。"""
    user = create_initial_admin(db, "a.-", "a" * 128)

    assert user is not None


def test_startup_skips_initial_admin_in_test(client: TestClient, db: Session) -> None:
    """テストのとき（APP_ENV=test）は、起動時に作らない。"""
    # client の作成で lifespan が実行されている
    assert _user_count(db) == 0


def test_startup_creates_initial_admin(monkeypatch: pytest.MonkeyPatch, db: Session) -> None:
    """テスト以外のときは、起動時に設定値から最初の管理者を作る。"""
    settings = get_settings().model_copy(
        update={
            "app_env": "development",
            "initial_admin_login_id": "admin",
            "initial_admin_password": "change-me-admin",
        }
    )
    assert isinstance(settings, Settings)
    monkeypatch.setattr(main_module, "get_settings", lambda: settings)

    with TestClient(main_module.app):
        pass

    db.expire_all()
    saved = db.scalars(select(User)).one()
    assert saved.login_id == "admin"
    assert saved.role == "admin"
