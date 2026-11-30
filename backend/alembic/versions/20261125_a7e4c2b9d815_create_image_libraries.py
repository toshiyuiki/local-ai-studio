"""projects に image_search_enabled を足し、画像ライブラリのテーブル（3つ）を作る

Revision ID: a7e4c2b9d815
Revises: f6b3d9a2c418
Create Date: 2026-11-25 12:00:00.000000+09:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from pgvector.sqlalchemy import Vector

# Alembic が使うリビジョンの識別子
revision: str = "a7e4c2b9d815"
down_revision: str | Sequence[str] | None = "f6b3d9a2c418"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """スキーマを新しくする（35_data_image_search.md）。"""
    # 今あるプロジェクトは、すべて画像検索が無効になる（既定値）
    op.add_column(
        "projects",
        sa.Column("image_search_enabled", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.create_table(
        "image_libraries",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("description", sa.Text(), server_default="", nullable=False),
        sa.Column("is_archived", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_image_libraries"),
        sa.UniqueConstraint("name", name="uq_image_libraries_name"),
    )
    op.create_table(
        "library_images",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("library_id", sa.BigInteger(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("content_type", sa.String(length=32), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("byte_size", sa.Integer(), nullable=False),
        sa.Column("width", sa.Integer(), nullable=True),
        sa.Column("height", sa.Integer(), nullable=True),
        sa.Column("thumbnail", sa.LargeBinary(), nullable=True),
        sa.Column("character_embedding", Vector(512), nullable=True),
        sa.Column("similar_embedding", Vector(768), nullable=True),
        sa.Column("character_model", sa.String(length=200), nullable=True),
        sa.Column("similar_model", sa.String(length=200), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("error_message", sa.String(length=200), nullable=True),
        sa.Column("created_by", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "content_type IN ('image/jpeg', 'image/png', 'image/webp')",
            name="ck_library_images_content_type",
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'processing', 'ready', 'error')",
            name="ck_library_images_status",
        ),
        sa.CheckConstraint(
            "status <> 'ready' OR (width IS NOT NULL AND height IS NOT NULL"
            " AND thumbnail IS NOT NULL AND character_embedding IS NOT NULL"
            " AND similar_embedding IS NOT NULL AND character_model IS NOT NULL"
            " AND similar_model IS NOT NULL)",
            name="ck_library_images_ready_columns",
        ),
        sa.ForeignKeyConstraint(
            ["library_id"],
            ["image_libraries.id"],
            name="fk_library_images_library_id_image_libraries",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_library_images_created_by_users"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_library_images"),
        sa.UniqueConstraint("library_id", "name", name="uq_library_images_library_id"),
    )
    op.create_index("ix_library_images_status_id", "library_images", ["status", "id"])
    op.create_index("ix_library_images_library_id_id", "library_images", ["library_id", "id"])
    op.create_table(
        "project_image_libraries",
        sa.Column("project_id", sa.BigInteger(), nullable=False),
        sa.Column("library_id", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_project_image_libraries_project_id_projects"
        ),
        sa.ForeignKeyConstraint(
            ["library_id"],
            ["image_libraries.id"],
            name="fk_project_image_libraries_library_id_image_libraries",
        ),
        sa.PrimaryKeyConstraint("project_id", "library_id", name="pk_project_image_libraries"),
    )


def downgrade() -> None:
    """スキーマを元に戻す。"""
    op.drop_table("project_image_libraries")
    op.drop_index("ix_library_images_library_id_id", table_name="library_images")
    op.drop_index("ix_library_images_status_id", table_name="library_images")
    op.drop_table("library_images")
    op.drop_table("image_libraries")
    op.drop_column("projects", "image_search_enabled")
