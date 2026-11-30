"""messages に prompt_tokens・completion_tokens を足す

Revision ID: f6b3d9a2c418
Revises: d2a7c5e3f914
Create Date: 2026-11-21 15:00:00.000000+09:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# Alembic が使うリビジョンの識別子
revision: str = "f6b3d9a2c418"
down_revision: str | Sequence[str] | None = "d2a7c5e3f914"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """スキーマを新しくする。"""
    # 列を足す前のメッセージは空のまま（過去の分は数えられない）
    op.add_column("messages", sa.Column("prompt_tokens", sa.Integer(), nullable=True))
    op.add_column("messages", sa.Column("completion_tokens", sa.Integer(), nullable=True))


def downgrade() -> None:
    """スキーマを元に戻す。"""
    op.drop_column("messages", "completion_tokens")
    op.drop_column("messages", "prompt_tokens")
