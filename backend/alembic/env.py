"""Alembic の実行環境。接続先は設定値（DATABASE_URL）から読む。"""

from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

# モデルを登録して、autogenerate で検出できるようにする
import app.models  # noqa: F401
from app.db.base import Base
from app.db.session import get_database_url

config = context.config

# ログの設定を alembic.ini から読む
if config.config_file_name is not None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata


def get_url() -> str:
    """接続先を返す。呼び出し側（テストなど）が指定していれば、それを優先する。"""
    return config.get_main_option("sqlalchemy.url") or get_database_url()


def run_migrations_offline() -> None:
    """DB に接続せず、SQL を出力する。"""
    context.configure(
        url=get_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """DB に接続して、マイグレーションを実行する。"""
    connectable = create_engine(get_url(), poolclass=pool.NullPool)
    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
