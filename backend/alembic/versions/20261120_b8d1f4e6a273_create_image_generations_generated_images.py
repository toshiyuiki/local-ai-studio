"""image_generations と generated_images を作る

Revision ID: b8d1f4e6a273
Revises: 7c3e9a1d5f62
Create Date: 2026-11-20 22:00:00.000000+09:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# Alembic が使うリビジョンの識別子
revision: str = "b8d1f4e6a273"
down_revision: str | Sequence[str] | None = "7c3e9a1d5f62"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """スキーマを新しくする。"""
    op.create_table(
        "image_generations",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("project_id", sa.BigInteger(), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("negative_prompt", sa.Text(), server_default="", nullable=False),
        sa.Column("model_name", sa.String(length=200), nullable=False),
        sa.Column(
            "loras",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("width", sa.SmallInteger(), nullable=False),
        sa.Column("height", sa.SmallInteger(), nullable=False),
        sa.Column("sampler", sa.String(length=16), nullable=False),
        sa.Column("steps", sa.SmallInteger(), nullable=False),
        sa.Column("cfg", sa.Numeric(precision=3, scale=1), nullable=False),
        sa.Column("seed", sa.BigInteger(), nullable=False),
        sa.Column("batch_size", sa.SmallInteger(), nullable=False),
        sa.Column("comfyui_prompt_id", sa.String(length=64), nullable=True),
        sa.Column("error_message", sa.String(length=200), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('queued', 'running', 'completed', 'error', 'canceled')",
            name="ck_image_generations_status",
        ),
        sa.CheckConstraint("sampler IN ('lcm', 'euler')", name="ck_image_generations_sampler"),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_image_generations_project_id_projects"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_image_generations_user_id_users"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_image_generations"),
    )
    op.create_index(
        "ix_image_generations_project_id_user_id_id",
        "image_generations",
        ["project_id", "user_id", "id"],
    )
    op.create_index("ix_image_generations_status_id", "image_generations", ["status", "id"])
    op.create_table(
        "generated_images",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("generation_id", sa.BigInteger(), nullable=False),
        sa.Column("image_index", sa.SmallInteger(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("byte_size", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["generation_id"],
            ["image_generations.id"],
            name="fk_generated_images_generation_id_image_generations",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_generated_images"),
        sa.UniqueConstraint(
            "generation_id", "image_index", name="uq_generated_images_generation_id"
        ),
    )


def downgrade() -> None:
    """スキーマを元に戻す。"""
    op.drop_table("generated_images")
    op.drop_index("ix_image_generations_status_id", table_name="image_generations")
    op.drop_index("ix_image_generations_project_id_user_id_id", table_name="image_generations")
    op.drop_table("image_generations")
