"""DB のエンジン、セッション、get_db（依存関係）。"""

from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings


def get_database_url() -> str:
    """接続先の URL を返す。テスト環境ではテスト用 DB を使う。"""
    settings = get_settings()
    if settings.app_env == "test":
        if not settings.test_database_url:
            raise RuntimeError("APP_ENV=test のときは TEST_DATABASE_URL を設定してください")
        return settings.test_database_url
    return settings.database_url


# pool_pre_ping：切れた接続を使う前に検知して、作り直す
# connect_timeout：DB が応答しないときに、ヘルスチェックなどが長く待たないようにする（秒）
engine = create_engine(get_database_url(), pool_pre_ping=True, connect_args={"connect_timeout": 5})

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    """リクエストごとに DB のセッションを渡し、終わったら閉じる。"""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
