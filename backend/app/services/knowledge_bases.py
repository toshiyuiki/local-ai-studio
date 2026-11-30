"""ナレッジ・文書・プロジェクトへの割り当ての管理（管理者向け。22_api_rag.md の「3.」）。

埋め込みは裏で行う（app/services/embedding_worker.py）。ここでは文書を pending で保存するだけ。
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Select, delete, exists, func, select
from sqlalchemy.orm import Session

from app.db.commit import commit_or_raise, flush_or_raise
from app.models import (
    Document,
    KnowledgeBase,
    Project,
    ProjectKnowledgeBase,
    User,
)
from app.models.knowledge import DOCUMENT_STATUS_ERROR, DOCUMENT_STATUS_PENDING
from app.services.audit import Actor, allowance_detail, changed_values, record_audit
from app.services.auth import now
from app.services.chunking import normalize_newlines

# 一意制約・主キーの名前（db/base.py の名前の付け方による）
KNOWLEDGE_BASE_NAME_UNIQUE_CONSTRAINT = "uq_knowledge_bases_name"
DOCUMENT_NAME_UNIQUE_CONSTRAINT = "uq_documents_knowledge_base_id"
PROJECT_KNOWLEDGE_BASE_PRIMARY_KEY = "pk_project_knowledge_bases"

# 登録できる文書の拡張子（大文字・小文字は区別しない）
DOCUMENT_EXTENSIONS = (".txt", ".md")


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


# ---- 文書 ----


def list_documents(db: Session, knowledge_base_id: int) -> Sequence[Document]:
    """ナレッジの文書を、登録した順（ID の順）に返す。"""
    return db.scalars(
        select(Document)
        .where(Document.knowledge_base_id == knowledge_base_id)
        .order_by(Document.id)
    ).all()


def get_document(db: Session, knowledge_base_id: int, document_id: int) -> Document | None:
    """ナレッジの文書を返す。ないとき・ほかのナレッジの文書のときは None。"""
    return db.scalars(
        select(Document).where(
            Document.id == document_id, Document.knowledge_base_id == knowledge_base_id
        )
    ).one_or_none()


def is_supported_document_name(name: str) -> bool:
    """文書の名前の末尾が、登録できる拡張子（.txt・.md。大文字・小文字は区別しない）か。"""
    return name.lower().endswith(DOCUMENT_EXTENSIONS)


def create_document(
    db: Session, knowledge_base_id: int, name: str, content: str, created_by: User
) -> Document:
    """文書を pending で登録する（埋め込みは裏の作業者が行う）。

    - 拡張子が .txt・.md でなければ UnsupportedDocumentTypeError
    - 同じナレッジに同じ名前の文書があれば DocumentNameTakenError
    本文の改行（CRLF・CR）は LF にそろえてから保存する。
    """
    if not is_supported_document_name(name):
        raise UnsupportedDocumentTypeError
    if db.scalar(
        select(
            exists().where(Document.knowledge_base_id == knowledge_base_id, Document.name == name)
        )
    ):
        raise DocumentNameTakenError
    normalized = normalize_newlines(content)
    created_at = now()
    document = Document(
        knowledge_base_id=knowledge_base_id,
        name=name,
        content=normalized,
        char_count=len(normalized),
        status=DOCUMENT_STATUS_PENDING,
        error_message=None,
        chunk_count=0,
        embedding_model=None,
        created_by=created_by.id,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(document)
    # 確認のあとに、同時に来たリクエストが同じ名前で登録したときも DocumentNameTakenError。
    # 操作ログに登録した文書の ID を入れるため、先にフラッシュする
    flush_or_raise(db, DOCUMENT_NAME_UNIQUE_CONSTRAINT, DocumentNameTakenError)
    # 本文は記録しない（34_data_usage_audit.md の「2.」）
    record_audit(
        db,
        created_by,
        "admin.document.create",
        target_type="document",
        target_id=document.id,
        detail={"knowledge_base_id": knowledge_base_id, "name": name},
    )
    commit_or_raise(db, DOCUMENT_NAME_UNIQUE_CONSTRAINT, DocumentNameTakenError)
    return document


def delete_document(db: Session, actor: Actor, document: Document) -> None:
    """文書を削除する（チャンクは外部キーの ON DELETE CASCADE で一緒に消える）。

    埋め込みの途中でも削除できる（作業者は、保存の前に文書が残っているかを確かめる）。
    """
    # 削除の前に、操作ログに入れる値を取り出しておく
    document_id, knowledge_base_id, name = document.id, document.knowledge_base_id, document.name
    result = db.execute(delete(Document).where(Document.id == document_id))
    # 確かめたあとに、同時に来たリクエストが先に削除していたら（消した行がなければ）記録しない
    if result.rowcount:
        record_audit(
            db,
            actor,
            "admin.document.delete",
            target_type="document",
            target_id=document_id,
            detail={"knowledge_base_id": knowledge_base_id, "name": name},
        )
    db.commit()


def retry_document(db: Session, actor: Actor, document: Document) -> Document:
    """error の文書を pending に戻し、error_message を空にする。

    error 以外なら DocumentNotRetryableError、削除されていたら DocumentNotFoundError。
    同時の操作に備えて、行をロックしてから確かめる。
    """
    locked = db.scalars(
        select(Document)
        .where(Document.id == document.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one_or_none()
    if locked is None:
        # 確かめたあとに、同時に来たリクエストで削除された
        db.rollback()
        raise DocumentNotFoundError
    if locked.status != DOCUMENT_STATUS_ERROR:
        db.rollback()
        raise DocumentNotRetryableError
    locked.status = DOCUMENT_STATUS_PENDING
    locked.error_message = None
    locked.updated_at = now()
    record_audit(
        db,
        actor,
        "admin.document.retry",
        target_type="document",
        target_id=locked.id,
        detail={"knowledge_base_id": locked.knowledge_base_id},
    )
    db.commit()
    return locked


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

    同時に来た設定のリクエストが、同じ行を追加して主キーの違反にならないよう、LLM の許可と同じく
    プロジェクトの行をロックしてから、今の割り当てを読んで確かめる。LLM と違い Ollama を
    呼ばないため、確認もすべてロックの中で行う。新しく割り当てるナレッジの行は、確認のあとに
    アーカイブされないよう FOR SHARE でロックする。それでも主キーの違反になったときは
    ConcurrentChangeError（409）にする。
    追加・削除があれば、操作ログ（admin.project_knowledge_bases.update）を記録する。
    """
    # 外部キーの確認（メンバーの追加など）とはぶつからないよう、FOR NO KEY UPDATE にする
    db.execute(select(Project.id).where(Project.id == project_id).with_for_update(key_share=True))
    wanted = list(dict.fromkeys(knowledge_base_ids))  # 重なった ID を1つにまとめる
    current = set(
        db.scalars(
            select(ProjectKnowledgeBase.knowledge_base_id).where(
                ProjectKnowledgeBase.project_id == project_id
            )
        ).all()
    )
    added = [kb_id for kb_id in wanted if kb_id not in current]
    if added:
        found = {
            kb.id: kb
            for kb in db.scalars(
                select(KnowledgeBase)
                .where(KnowledgeBase.id.in_(added))
                .order_by(KnowledgeBase.id)
                .with_for_update(read=True)
                .execution_options(populate_existing=True)
            ).all()
        }
        missing = sorted(kb_id for kb_id in added if kb_id not in found)
        if missing:
            db.rollback()
            raise KnowledgeBasesNotFoundError(missing)
        archived = sorted(
            (found[kb_id] for kb_id in added if found[kb_id].is_archived),
            key=lambda kb: (kb.name, kb.id),
        )
        if archived:
            db.rollback()
            raise ArchivedKnowledgeBasesError([kb.name for kb in archived])
    removed = current - set(wanted)
    if removed:
        db.execute(
            delete(ProjectKnowledgeBase).where(
                ProjectKnowledgeBase.project_id == project_id,
                ProjectKnowledgeBase.knowledge_base_id.in_(removed),
            )
        )
    created_at = now()
    for kb_id in added:
        db.add(
            ProjectKnowledgeBase(
                project_id=project_id, knowledge_base_id=kb_id, created_at=created_at
            )
        )
    detail = allowance_detail(current, wanted)
    if detail is not None:
        # 追加・削除がどちらもなければ記録しない
        record_audit(
            db, actor, "admin.project_knowledge_bases.update", project_id=project_id, detail=detail
        )
    commit_or_raise(db, PROJECT_KNOWLEDGE_BASE_PRIMARY_KEY, ConcurrentChangeError)
    return list_project_knowledge_bases(db, project_id)


# ---- 例外 ----


class KnowledgeBaseNameTakenError(Exception):
    """ナレッジの名称がすでに使われている。"""


class UnsupportedDocumentTypeError(Exception):
    """文書の名前の末尾が .txt・.md でない。"""


class DocumentNameTakenError(Exception):
    """同じナレッジに、同じ名前の文書がすでにある。"""


class DocumentNotRetryableError(Exception):
    """error でない文書の埋め込みを、やり直そうとした。"""


class DocumentNotFoundError(Exception):
    """文書が削除されていた。"""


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
