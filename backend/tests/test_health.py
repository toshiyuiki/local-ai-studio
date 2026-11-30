"""ヘルスチェック API のテスト。"""

from collections.abc import Iterator

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.main import app


def test_health_ok(client: TestClient) -> None:
    """DB に接続できるときは 200 と ok を返す。"""
    response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "db": "ok"}


def test_health_db_error(client: TestClient) -> None:
    """DB に接続できないときは 503 と error を返す。"""
    # 接続できない宛先（ポート 1）を指すセッションに差し替える
    broken_engine = create_engine(
        "postgresql+psycopg://user:pass@127.0.0.1:1/none",
        connect_args={"connect_timeout": 1},
    )

    def override_get_db() -> Iterator[Session]:
        db = Session(bind=broken_engine)
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        response = client.get("/api/health")
    finally:
        broken_engine.dispose()

    assert response.status_code == 503
    assert response.json() == {"status": "error", "db": "error"}
