"""ナレッジの文書の管理（管理者向け。22_api_rag.md の「3.」）。

埋め込みは裏で行う（app/services/embedding_worker.py）。ここでは文書を pending で保存するだけ。
ナレッジ・プロジェクトへの割り当ては knowledge_bases.py（08_backend_additions.md の「12.」の③）。
"""

from collections.abc import Sequence

from sqlalchemy import delete, exists, select
from sqlalchemy.orm import Session

from app.db.commit import commit_or_raise, flush_or_raise
from app.models import Document, User
from app.models.knowledge import DOCUMENT_STATUS_ERROR, DOCUMENT_STATUS_PENDING
from app.services.audit import Actor, record_audit
from app.services.auth import now
from app.services.chunking import normalize_newlines

# 一意制約の名前（db/base.py の名前の付け方による）
DOCUMENT_NAME_UNIQUE_CONSTRAINT = "uq_documents_knowledge_base_id"

# 登録できる文書の拡張子（大文字・小文字は区別しない）
DOCUMENT_EXTENSIONS = (".txt", ".md")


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


# ---- 例外 ----


class UnsupportedDocumentTypeError(Exception):
    """文書の名前の末尾が .txt・.md でない。"""


class DocumentNameTakenError(Exception):
    """同じナレッジに、同じ名前の文書がすでにある。"""


class DocumentNotRetryableError(Exception):
    """error でない文書の埋め込みを、やり直そうとした。"""


class DocumentNotFoundError(Exception):
    """文書が削除されていた。"""
