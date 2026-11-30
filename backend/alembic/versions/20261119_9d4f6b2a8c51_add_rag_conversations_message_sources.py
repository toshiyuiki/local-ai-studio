"""conversations に kind・knowledge_base_id を加え、message_sources を作る

Revision ID: 9d4f6b2a8c51
Revises: 5a2c8e1f7b34
Create Date: 2026-11-19 18:00:00.000000+09:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# Alembic が使うリビジョンの識別子
revision: str = "9d4f6b2a8c51"
down_revision: str | Sequence[str] | None = "5a2c8e1f7b34"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """スキーマを新しくする。"""
    # 今ある会話は、すべて chat になる（既定値）
    op.add_column(
        "conversations",
        sa.Column("kind", sa.String(length=16), server_default="chat", nullable=False),
    )
    op.add_column("conversations", sa.Column("knowledge_base_id", sa.BigInteger(), nullable=True))
    op.create_foreign_key(
        "fk_conversations_knowledge_base_id_knowledge_bases",
        "conversations",
        "knowledge_bases",
        ["knowledge_base_id"],
        ["id"],
    )
    # kind が rag のときだけ knowledge_base_id が入る（chat なら空、rag なら必須）
    op.create_check_constraint(
        "ck_conversations_kind",
        "conversations",
        "(kind = 'chat' AND knowledge_base_id IS NULL)"
        " OR (kind = 'rag' AND knowledge_base_id IS NOT NULL)",
    )
    # 種類ごとに一覧を取得するため、索引に kind を加える
    op.drop_index("ix_conversations_project_id_user_id_updated_at", table_name="conversations")
    op.create_index(
        "ix_conversations_project_id_user_id_kind_updated_at",
        "conversations",
        ["project_id", "user_id", "kind", "updated_at"],
    )
    op.create_table(
        "message_sources",
        sa.Column("message_id", sa.BigInteger(), nullable=False),
        sa.Column("rank", sa.SmallInteger(), nullable=False),
        sa.Column("document_id", sa.BigInteger(), nullable=True),
        sa.Column("document_name", sa.String(length=200), nullable=False),
        sa.Column("chunk_index", sa.Integer(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(
            ["message_id"], ["messages.id"], name="fk_message_sources_message_id_messages"
        ),
        sa.ForeignKeyConstraint(
            ["document_id"],
            ["documents.id"],
            name="fk_message_sources_document_id_documents",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("message_id", "rank", name="pk_message_sources"),
    )


def downgrade() -> None:
    """スキーマを元に戻す。

    データは消さない（RAG の会話は、種類の列がなくなり、チャットの会話として残る）。
    """
    op.drop_table("message_sources")
    op.drop_index("ix_conversations_project_id_user_id_kind_updated_at", table_name="conversations")
    op.create_index(
        "ix_conversations_project_id_user_id_updated_at",
        "conversations",
        ["project_id", "user_id", "updated_at"],
    )
    op.drop_constraint("ck_conversations_kind", "conversations", type_="check")
    op.drop_constraint(
        "fk_conversations_knowledge_base_id_knowledge_bases", "conversations", type_="foreignkey"
    )
    op.drop_column("conversations", "knowledge_base_id")
    op.drop_column("conversations", "kind")
