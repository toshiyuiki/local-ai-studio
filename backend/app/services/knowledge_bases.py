"""ナレッジ・プロジェクトへの割り当ての管理（管理者向け。22_api_rag.md の「3.」）。

文書の管理は knowledge_documents.py（08_backend_additions.md の「12.」の③）。
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Select, exists, func, select
from sqlalchemy.orm import Session

from app.db.commit import commit_or_raise, flush_or_raise
from app.models import (
    Document,
    KnowledgeBase,
    ProjectKnowledgeBase,
)
from app.services.audit import Actor, changed_values, record_audit
from app.services.auth import now
from app.services.project_assignments import AssignmentKind, replace_project_assignments

# 一意制約・主キーの名前（db/base.py の名前の付け方による）
KNOWLEDGE_BASE_NAME_UNIQUE_CONSTRAINT = "uq_knowledge_bases_name"
PROJECT_KNOWLEDGE_BASE_PRIMARY_KEY = "pk_project_knowledge_bases"


@dataclass(frozen=True)
class KnowledgeBaseWithCounts:
    """ナレッジと、文書の数・割り当てているプロジェクトの数。"""

    knowledge_base: KnowledgeBase
    document_count: int
    project_count: int


@dataclass(frozen=True)
class AssignedKnowledgeBase:
    """プロジェクトに割り当てたナレッジと、割り当てた日時。"""

    knowledge_base: KnowledgeBase
    assigned_at: datetime


# ---- ナレッジ ----


def _select_with_counts() -> Select[tuple[KnowledgeBase, int, int]]:
    """ナレッジと、文書の数（状態を問わない）・プロジェクトの数（アーカイブも含む）を取る問い合わせ。"""
    document_count = (
        select(func.count())
        .select_from(Document)
        .where(Document.knowledge_base_id == KnowledgeBase.id)
        .correlate(KnowledgeBase)
        .scalar_subquery()
    )
    project_count = (
        select(func.count())
        .select_from(ProjectKnowledgeBase)
        .where(ProjectKnowledgeBase.knowledge_base_id == KnowledgeBase.id)
        .correlate(KnowledgeBase)
        .scalar_subquery()
    )
    return select(KnowledgeBase, document_count, project_count)


def list_knowledge_bases(db: Session) -> list[KnowledgeBaseWithCounts]:
    """ナレッジの一覧（アーカイブしたものも含む）を、ID の順に返す。"""
    rows = db.execute(_select_with_counts().order_by(KnowledgeBase.id)).all()
    return [KnowledgeBaseWithCounts(kb, documents, projects) for kb, documents, projects in rows]


def get_knowledge_base(db: Session, knowledge_base_id: int) -> KnowledgeBaseWithCounts | None:
    """ナレッジと件数を返す（なければ None）。"""
    row = db.execute(
        _select_with_counts().where(KnowledgeBase.id == knowledge_base_id)
    ).one_or_none()
    if row is None:
        return None
    kb, documents, projects = row
    return KnowledgeBaseWithCounts(kb, documents, projects)


def _name_taken(db: Session, name: str, exclude_id: int | None = None) -> bool:
    """名称が、ほかのナレッジ（アーカイブしたものも含む）で使われているか。"""
    query = exists().where(KnowledgeBase.name == name)
    if exclude_id is not None:
        query = query.where(KnowledgeBase.id != exclude_id)
    return bool(db.scalar(select(query)))


def _commit_knowledge_base(db: Session) -> None:
    """コミットする。名称の一意制約に反したら KnowledgeBaseNameTakenError。"""
    commit_or_raise(db, KNOWLEDGE_BASE_NAME_UNIQUE_CONSTRAINT, KnowledgeBaseNameTakenError)


def create_knowledge_base(
    db: Session, actor: Actor, name: str, description: str
) -> KnowledgeBaseWithCounts:
    """ナレッジを作る。名称が使われていれば KnowledgeBaseNameTakenError。

    actor は操作する管理者（操作ログに記録する）。
    """
    if _name_taken(db, name):
        raise KnowledgeBaseNameTakenError
    created_at = now()
    kb = KnowledgeBase(
        name=name,
        description=description,
        is_archived=False,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(kb)
    # 操作ログに作ったナレッジの ID を入れるため、先にフラッシュする
    flush_or_raise(db, KNOWLEDGE_BASE_NAME_UNIQUE_CONSTRAINT, KnowledgeBaseNameTakenError)
    record_audit(
        db,
        actor,
        "admin.knowledge_base.create",
        target_type="knowledge_base",
        target_id=kb.id,
        detail={"name": name, "description": description},
    )
    _commit_knowledge_base(db)
    return KnowledgeBaseWithCounts(kb, document_count=0, project_count=0)


def update_knowledge_base(
    db: Session,
    actor: Actor,
    kb: KnowledgeBase,
    *,
    name: str | None = None,
    description: str | None = None,
    is_archived: bool | None = None,
) -> KnowledgeBase:
    """ナレッジを変更する。None の項目は変えない。項目を1つ以上送ったときだけ updated_at を変える。

    名称が使われていれば KnowledgeBaseNameTakenError。
    """
    if name is not None and _name_taken(db, name, exclude_id=kb.id):
        raise KnowledgeBaseNameTakenError
    changes = {"name": name, "description": description, "is_archived": is_archived}
    # 操作ログの detail（値を変える前に、今の値と比べる）
    detail = changed_values(kb, changes)
    changed = False
    for attribute, value in changes.items():
        if value is not None:
            setattr(kb, attribute, value)
            changed = True
    if changed:
        kb.updated_at = now()
    if detail:
        # 何も変わらなかったら記録しない
        record_audit(
            db,
            actor,
            "admin.knowledge_base.update",
            target_type="knowledge_base",
            target_id=kb.id,
            detail=detail,
        )
    _commit_knowledge_base(db)
    return kb


# ---- プロジェクトへの割り当て ----


def list_project_knowledge_bases(db: Session, project_id: int) -> list[AssignedKnowledgeBase]:
    """プロジェクトに割り当てたナレッジ（アーカイブしたものも含む）を、名前の順に返す。"""
    rows = db.execute(
        select(KnowledgeBase, ProjectKnowledgeBase.created_at)
        .join(ProjectKnowledgeBase, ProjectKnowledgeBase.knowledge_base_id == KnowledgeBase.id)
        .where(ProjectKnowledgeBase.project_id == project_id)
        .order_by(KnowledgeBase.name, KnowledgeBase.id)
    ).all()
    return [AssignedKnowledgeBase(kb, assigned_at) for kb, assigned_at in rows]


def select_available_knowledge_bases(project_id: int) -> Select[tuple[KnowledgeBase]]:
    """プロジェクトに割り当てた、アーカイブしていないナレッジ（使えるナレッジ）を選ぶ問い合わせ。

    プロジェクトの情報の knowledge_bases と、RAG の会話のナレッジの確認で、同じ条件を使う。
    """
    return (
        select(KnowledgeBase)
        .join(ProjectKnowledgeBase, ProjectKnowledgeBase.knowledge_base_id == KnowledgeBase.id)
        .where(
            ProjectKnowledgeBase.project_id == project_id,
            KnowledgeBase.is_archived.is_(False),
        )
    )


def list_available_knowledge_bases(db: Session, project_id: int) -> Sequence[KnowledgeBase]:
    """プロジェクトに割り当てた、アーカイブしていないナレッジを、名前の順に返す。"""
    return db.scalars(
        select_available_knowledge_bases(project_id).order_by(KnowledgeBase.name, KnowledgeBase.id)
    ).all()


def replace_project_knowledge_bases(
    db: Session, actor: Actor, project_id: int, knowledge_base_ids: Sequence[int]
) -> list[AssignedKnowledgeBase]:
    """プロジェクトに割り当てるナレッジを、knowledge_base_ids でまとめて置き換える。

    今も割り当てているナレッジは、割り当てた日時をそのまま残す。
    - 存在しない ID があれば KnowledgeBasesNotFoundError
    - 新しく割り当てるナレッジがアーカイブ済みなら ArchivedKnowledgeBasesError
      （今の割り当てを残すだけなら、アーカイブ済みでもよい）

    ロックの取り方と順は project_assignments.replace_project_assignments（画像ライブラリと共通）。
    同時に来たほかの設定と重なって主キーの違反になったときは ConcurrentChangeError（409）にする。
    追加・削除があれば、操作ログ（admin.project_knowledge_bases.update）を記録する。
    """
    replace_project_assignments(
        db, actor, project_id, knowledge_base_ids, _KNOWLEDGE_BASE_ASSIGNMENT
    )
    return list_project_knowledge_bases(db, project_id)


# ---- 例外 ----


class KnowledgeBaseNameTakenError(Exception):
    """ナレッジの名称がすでに使われている。"""


class KnowledgeBasesNotFoundError(Exception):
    """割り当てようとしたナレッジが存在しない。ids に存在しない ID（小さい順）を持つ。"""

    def __init__(self, ids: list[int]) -> None:
        super().__init__(ids)
        self.ids = ids


class ArchivedKnowledgeBasesError(Exception):
    """新しく割り当てようとしたナレッジがアーカイブ済み。names に名前（名前の順）を持つ。"""

    def __init__(self, names: list[str]) -> None:
        super().__init__(names)
        self.names = names


class ConcurrentChangeError(Exception):
    """同時に来たほかの設定と重なった。"""


# 割り当ての置き換えで、ナレッジの割り当てに使うもの（project_assignments.py）
_KNOWLEDGE_BASE_ASSIGNMENT = AssignmentKind(
    table=ProjectKnowledgeBase,
    target_id=ProjectKnowledgeBase.knowledge_base_id,
    target=KnowledgeBase,
    primary_key=PROJECT_KNOWLEDGE_BASE_PRIMARY_KEY,
    not_found_error=KnowledgeBasesNotFoundError,
    archived_error=ArchivedKnowledgeBasesError,
    concurrent_error=ConcurrentChangeError,
    audit_action="admin.project_knowledge_bases.update",
)
