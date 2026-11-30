"""project_llm_models を作る

Revision ID: c4d7e2a9f150
Revises: 8b2e5d4c1a90
Create Date: 2026-11-14 20:00:00.000000+09:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# Alembic が使うリビジョンの識別子
revision: str = "c4d7e2a9f150"
down_revision: str | Sequence[str] | None = "8b2e5d4c1a90"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """スキーマを新しくする。"""
    op.create_table(
        "project_llm_models",
        sa.Column("project_id", sa.BigInteger(), nullable=False),
        sa.Column("model_name", sa.String(length=200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_project_llm_models_project_id_projects"
        ),
        sa.PrimaryKeyConstraint("project_id", "model_name", name="pk_project_llm_models"),
    )


def downgrade() -> None:
    """スキーマを元に戻す。"""
    op.drop_table("project_llm_models")
