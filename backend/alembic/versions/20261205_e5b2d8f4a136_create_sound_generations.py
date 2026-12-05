"""projects に sound_enabled を足し、効果音の生成のテーブル（sound_generations）を作る

Revision ID: e5b2d8f4a136
Revises: c3f8a1e5d927
Create Date: 2026-12-05 12:00:00.000000+09:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# Alembic が使うリビジョンの識別子
revision: str = "e5b2d8f4a136"
down_revision: str | Sequence[str] | None = "c3f8a1e5d927"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """スキーマを新しくする（37_data_sound.md）。"""
    # 今あるプロジェクトは、すべて効果音が無効になる（既定値）
    op.add_column(
        "projects",
        sa.Column("sound_enabled", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.create_table(
        "sound_generations",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("project_id", sa.BigInteger(), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("negative_prompt", sa.Text(), server_default="", nullable=False),
        sa.Column("seconds", sa.SmallInteger(), nullable=False),
        sa.Column("steps", sa.SmallInteger(), nullable=False),
        sa.Column("seed", sa.BigInteger(), nullable=False),
        sa.Column("comfyui_prompt_id", sa.String(length=64), nullable=True),
        sa.Column("audio", sa.LargeBinary(), nullable=True),
        sa.Column("audio_size", sa.Integer(), nullable=True),
        sa.Column("error_message", sa.String(length=200), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('queued', 'running', 'completed', 'error', 'canceled')",
            name="ck_sound_generations_status",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_sound_generations_project_id_projects"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_sound_generations_user_id_users"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_sound_generations"),
    )
    op.create_index(
        "ix_sound_generations_project_id_user_id_id",
        "sound_generations",
        ["project_id", "user_id", "id"],
        unique=False,
    )
    op.create_index(
        "ix_sound_generations_status_id", "sound_generations", ["status", "id"], unique=False
    )


def downgrade() -> None:
    """スキーマを元に戻す。"""
    op.drop_index("ix_sound_generations_status_id", table_name="sound_generations")
    op.drop_index("ix_sound_generations_project_id_user_id_id", table_name="sound_generations")
    op.drop_table("sound_generations")
    op.drop_column("projects", "sound_enabled")
