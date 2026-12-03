"""projects に model3d_enabled を足し、3D モデルのテーブル（model3d_items）を作る

Revision ID: c3f8a1e5d927
Revises: a7e4c2b9d815
Create Date: 2026-12-03 12:00:00.000000+09:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# Alembic が使うリビジョンの識別子
revision: str = "c3f8a1e5d927"
down_revision: str | Sequence[str] | None = "a7e4c2b9d815"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """スキーマを新しくする（36_data_model3d.md）。"""
    # 今あるプロジェクトは、すべて 3D モデルが無効になる（既定値）
    op.add_column(
        "projects",
        sa.Column("model3d_enabled", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.create_table(
        "model3d_items",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("project_id", sa.BigInteger(), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("title", sa.String(length=100), server_default="", nullable=False),
        sa.Column("script", sa.Text(), nullable=False),
        sa.Column("glb", sa.LargeBinary(), nullable=False),
        sa.Column("glb_size", sa.Integer(), nullable=False),
        sa.Column("preview_png", sa.LargeBinary(), nullable=False),
        sa.Column("size_x", sa.Double(), nullable=False),
        sa.Column("size_y", sa.Double(), nullable=False),
        sa.Column("size_z", sa.Double(), nullable=False),
        sa.Column("vertex_count", sa.Integer(), nullable=False),
        sa.Column("face_count", sa.Integer(), nullable=False),
        sa.Column("components", sa.Integer(), nullable=False),
        sa.Column("watertight", sa.Boolean(), nullable=False),
        sa.Column(
            "warnings",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("elapsed_ms", sa.Integer(), nullable=False),
        sa.Column("forma_version", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_model3d_items_project_id_projects"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_model3d_items_user_id_users"),
        sa.PrimaryKeyConstraint("id", name="pk_model3d_items"),
    )
    op.create_index(
        "ix_model3d_items_project_id_user_id_id",
        "model3d_items",
        ["project_id", "user_id", "id"],
        unique=False,
    )


def downgrade() -> None:
    """スキーマを元に戻す。"""
    op.drop_index("ix_model3d_items_project_id_user_id_id", table_name="model3d_items")
    op.drop_table("model3d_items")
    op.drop_column("projects", "model3d_enabled")
