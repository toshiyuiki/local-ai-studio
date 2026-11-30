"""audit_logs を作る

Revision ID: d2a7c5e3f914
Revises: b8d1f4e6a273
Create Date: 2026-11-21 12:00:00.000000+09:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# Alembic が使うリビジョンの識別子
revision: str = "d2a7c5e3f914"
down_revision: str | Sequence[str] | None = "b8d1f4e6a273"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """スキーマを新しくする。"""
    op.create_table(
        "audit_logs",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=True),
        sa.Column("login_id", sa.String(length=32), nullable=False),
        sa.Column("action", sa.String(length=64), nullable=False),
        sa.Column("project_id", sa.BigInteger(), nullable=True),
        sa.Column("target_type", sa.String(length=32), nullable=True),
        sa.Column("target_id", sa.BigInteger(), nullable=True),
        sa.Column(
            "detail",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_audit_logs_project_id_projects"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_audit_logs_user_id_users"),
        sa.PrimaryKeyConstraint("id", name="pk_audit_logs"),
    )
    op.create_index("ix_audit_logs_user_id_id", "audit_logs", ["user_id", "id"])
    op.create_index("ix_audit_logs_action_id", "audit_logs", ["action", "id"])


def downgrade() -> None:
    """スキーマを元に戻す。"""
    op.drop_index("ix_audit_logs_action_id", table_name="audit_logs")
    op.drop_index("ix_audit_logs_user_id_id", table_name="audit_logs")
    op.drop_table("audit_logs")
