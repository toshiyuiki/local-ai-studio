"""projects に voice_enabled を足し、ボイスの生成のテーブル（voice_generations）を作る

Revision ID: a7d3c9e1f482
Revises: f1c7a3e9b254
Create Date: 2026-12-06 10:00:00.000000+09:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# Alembic が使うリビジョンの識別子
revision: str = "a7d3c9e1f482"
down_revision: str | Sequence[str] | None = "f1c7a3e9b254"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """スキーマを新しくする（38_data_voice.md）。"""
    # 今あるプロジェクトは、すべてボイスが無効になる（既定値）
    op.add_column(
        "projects",
        sa.Column("voice_enabled", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.create_table(
        "voice_generations",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("project_id", sa.BigInteger(), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("voice", sa.String(length=100), nullable=False),
        sa.Column("style", sa.String(length=50), nullable=False),
        sa.Column("speed", sa.Numeric(precision=2, scale=1), nullable=False),
        sa.Column("style_weight", sa.Numeric(precision=3, scale=1), nullable=False),
        sa.Column("pitch", sa.Numeric(precision=2, scale=1), nullable=False),
        sa.Column("audio", sa.LargeBinary(), nullable=True),
        sa.Column("audio_size", sa.Integer(), nullable=True),
        sa.Column("audio_seconds", sa.Numeric(precision=5, scale=1), nullable=True),
        sa.Column("error_message", sa.String(length=200), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('queued', 'running', 'completed', 'error', 'canceled')",
            name="ck_voice_generations_status",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_voice_generations_project_id_projects"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_voice_generations_user_id_users"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_voice_generations"),
    )
    op.create_index(
        "ix_voice_generations_project_id_user_id_id",
        "voice_generations",
        ["project_id", "user_id", "id"],
        unique=False,
    )
    op.create_index(
        "ix_voice_generations_status_id", "voice_generations", ["status", "id"], unique=False
    )


def downgrade() -> None:
    """スキーマを元に戻す。"""
    op.drop_index("ix_voice_generations_status_id", table_name="voice_generations")
    op.drop_index("ix_voice_generations_project_id_user_id_id", table_name="voice_generations")
    op.drop_table("voice_generations")
    op.drop_column("projects", "voice_enabled")
