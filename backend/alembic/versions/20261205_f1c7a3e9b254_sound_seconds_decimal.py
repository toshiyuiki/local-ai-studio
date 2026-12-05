"""sound_generations.seconds を小数第 1 位までの数（numeric(3,1)）にする

Revision ID: f1c7a3e9b254
Revises: e5b2d8f4a136
Create Date: 2026-12-05 18:00:00.000000+09:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# Alembic が使うリビジョンの識別子
revision: str = "f1c7a3e9b254"
down_revision: str | Sequence[str] | None = "e5b2d8f4a136"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """スキーマを新しくする（37_data_sound.md）。今の行（1〜10 の整数）はそのままの値になる。"""
    op.alter_column(
        "sound_generations",
        "seconds",
        existing_type=sa.SmallInteger(),
        type_=sa.Numeric(3, 1),
        existing_nullable=False,
        postgresql_using="seconds::numeric(3,1)",
    )


def downgrade() -> None:
    """スキーマを元に戻す。小数の長さは四捨五入し、1 秒より短いものは 1 秒にする。"""
    op.alter_column(
        "sound_generations",
        "seconds",
        existing_type=sa.Numeric(3, 1),
        type_=sa.SmallInteger(),
        existing_nullable=False,
        postgresql_using="GREATEST(1, ROUND(seconds))::smallint",
    )
