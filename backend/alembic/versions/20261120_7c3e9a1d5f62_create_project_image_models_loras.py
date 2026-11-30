"""project_image_models と project_loras を作る

Revision ID: 7c3e9a1d5f62
Revises: 9d4f6b2a8c51
Create Date: 2026-11-20 20:00:00.000000+09:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# Alembic が使うリビジョンの識別子
revision: str = "7c3e9a1d5f62"
down_revision: str | Sequence[str] | None = "9d4f6b2a8c51"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """スキーマを新しくする。"""
    op.create_table(
        "project_image_models",
        sa.Column("project_id", sa.BigInteger(), nullable=False),
        sa.Column("model_name", sa.String(length=200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_project_image_models_project_id_projects"
        ),
        sa.PrimaryKeyConstraint("project_id", "model_name", name="pk_project_image_models"),
    )
    op.create_table(
        "project_loras",
        sa.Column("project_id", sa.BigInteger(), nullable=False),
        sa.Column("lora_name", sa.String(length=200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_project_loras_project_id_projects"
        ),
        sa.PrimaryKeyConstraint("project_id", "lora_name", name="pk_project_loras"),
    )


def downgrade() -> None:
    """スキーマを元に戻す。"""
    op.drop_table("project_loras")
    op.drop_table("project_image_models")
