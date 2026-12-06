"""ナレッジと文書の管理の API（/api/admin/knowledge-bases...）。管理者だけが使える。

22_api_rag.md の「3.」。プロジェクトへの割り当ては admin_project_allowances.py に置く。
"""

from fastapi import HTTPException, Response, status

from app.api.deps import CurrentAdmin, DbSession, DocumentId, KnowledgeBaseId, admin_router
from app.api.errors import (
    DOCUMENT_NAME_TAKEN_DETAIL,
    DOCUMENT_NOT_FOUND_DETAIL,
    DOCUMENT_NOT_RETRYABLE_DETAIL,
    KNOWLEDGE_BASE_NAME_TAKEN_DETAIL,
    KNOWLEDGE_BASE_NOT_FOUND_DETAIL,
    UNSUPPORTED_DOCUMENT_TYPE_DETAIL,
)
from app.models import Document, KnowledgeBase
from app.schemas.admin_knowledge import (
    AdminKnowledgeBase,
    KnowledgeBaseCreateRequest,
    KnowledgeBaseUpdateRequest,
    KnowledgeDocument,
    KnowledgeDocumentCreateRequest,
    KnowledgeDocumentRetryRequest,
)
from app.services import knowledge_bases as knowledge_bases_service
from app.services import knowledge_documents as knowledge_documents_service

# ルーターのすべての API で、管理者かを確かめる（一般ユーザーは 403）
router = admin_router("/admin/knowledge-bases")

_KNOWLEDGE_BASE_NOT_FOUND_RESPONSE = {404: {"description": "ナレッジがない"}}
_DOCUMENT_NOT_FOUND_RESPONSE = {
    404: {"description": "ナレッジがない、または文書がない（ほかのナレッジの文書も）"}
}


def _to_admin_knowledge_base(
    item: knowledge_bases_service.KnowledgeBaseWithCounts,
) -> AdminKnowledgeBase:
    kb = item.knowledge_base
    return AdminKnowledgeBase(
        id=kb.id,
        name=kb.name,
        description=kb.description,
        is_archived=kb.is_archived,
        document_count=item.document_count,
        project_count=item.project_count,
        created_at=kb.created_at,
        updated_at=kb.updated_at,
    )


def _get_with_counts_or_404(
    db: DbSession, knowledge_base_id: int
) -> knowledge_bases_service.KnowledgeBaseWithCounts:
    """ナレッジと件数を返す。なければ 404。"""
    item = knowledge_bases_service.get_knowledge_base(db, knowledge_base_id)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=KNOWLEDGE_BASE_NOT_FOUND_DETAIL
        )
    return item


def _get_knowledge_base_or_404(db: DbSession, knowledge_base_id: int) -> KnowledgeBase:
    """ナレッジだけを返す（件数は数えない）。なければ 404。"""
    kb = db.get(KnowledgeBase, knowledge_base_id)
    if kb is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=KNOWLEDGE_BASE_NOT_FOUND_DETAIL
        )
    return kb


def _get_document_or_404(db: DbSession, knowledge_base_id: int, document_id: int) -> Document:
    """ナレッジの文書を返す。ナレッジがなければ「ナレッジが見つかりません」の 404、
    文書がない・ほかのナレッジの文書なら「文書が見つかりません」の 404。"""
    _get_knowledge_base_or_404(db, knowledge_base_id)
    document = knowledge_documents_service.get_document(db, knowledge_base_id, document_id)
    if document is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=DOCUMENT_NOT_FOUND_DETAIL)
    return document


def _name_taken() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT, detail=KNOWLEDGE_BASE_NAME_TAKEN_DETAIL
    )


# ---- ナレッジ ----


@router.get("", response_model=list[AdminKnowledgeBase])
def list_knowledge_bases(db: DbSession) -> list[AdminKnowledgeBase]:
    """ナレッジの一覧（アーカイブしたものも含む。ID の順）。"""
    return [
        _to_admin_knowledge_base(item) for item in knowledge_bases_service.list_knowledge_bases(db)
    ]


@router.post(
    "",
    response_model=AdminKnowledgeBase,
    status_code=status.HTTP_201_CREATED,
    responses={409: {"description": "名称がすでに使われている"}},
)
def create_knowledge_base(
    body: KnowledgeBaseCreateRequest, actor: CurrentAdmin, db: DbSession
) -> AdminKnowledgeBase:
    """ナレッジを作る。"""
    try:
        item = knowledge_bases_service.create_knowledge_base(db, actor, body.name, body.description)
    except knowledge_bases_service.KnowledgeBaseNameTakenError:
        raise _name_taken() from None
    return _to_admin_knowledge_base(item)


@router.get(
    "/{knowledge_base_id}",
    response_model=AdminKnowledgeBase,
    responses=_KNOWLEDGE_BASE_NOT_FOUND_RESPONSE,
)
def get_knowledge_base(knowledge_base_id: KnowledgeBaseId, db: DbSession) -> AdminKnowledgeBase:
    """ナレッジの情報（アーカイブしたものも含む）。"""
    return _to_admin_knowledge_base(_get_with_counts_or_404(db, knowledge_base_id))


@router.patch(
    "/{knowledge_base_id}",
    response_model=AdminKnowledgeBase,
    responses={
        **_KNOWLEDGE_BASE_NOT_FOUND_RESPONSE,
        409: {"description": "名称がすでに使われている"},
    },
)
def update_knowledge_base(
    knowledge_base_id: KnowledgeBaseId,
    body: KnowledgeBaseUpdateRequest,
    actor: CurrentAdmin,
    db: DbSession,
) -> AdminKnowledgeBase:
    """ナレッジを変更する（名称、説明、アーカイブ）。送った項目だけを変える。"""
    # 件数は変更で変わらないため、変更の前に一緒に取得する
    item = _get_with_counts_or_404(db, knowledge_base_id)
    # 省略した項目は None のまま（null は型の確認で 422 になる）
    try:
        knowledge_bases_service.update_knowledge_base(
            db,
            actor,
            item.knowledge_base,
            name=body.name,
            description=body.description,
            is_archived=body.is_archived,
        )
    except knowledge_bases_service.KnowledgeBaseNameTakenError:
        raise _name_taken() from None
    # item.knowledge_base は変更した値を持っている（コミットで値を読み直さない設定のため）
    return _to_admin_knowledge_base(item)


# ---- 文書 ----


@router.get(
    "/{knowledge_base_id}/documents",
    response_model=list[KnowledgeDocument],
    responses=_KNOWLEDGE_BASE_NOT_FOUND_RESPONSE,
)
def list_documents(knowledge_base_id: KnowledgeBaseId, db: DbSession) -> list[KnowledgeDocument]:
    """ナレッジの文書の一覧（登録した順）。本文は含めない。"""
    _get_knowledge_base_or_404(db, knowledge_base_id)
    return [
        KnowledgeDocument.model_validate(document)
        for document in knowledge_documents_service.list_documents(db, knowledge_base_id)
    ]


@router.post(
    "/{knowledge_base_id}/documents",
    response_model=KnowledgeDocument,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {"description": "名前の末尾が .txt・.md でない"},
        **_KNOWLEDGE_BASE_NOT_FOUND_RESPONSE,
        409: {"description": "同じ名前の文書がすでにある"},
    },
)
def create_document(
    knowledge_base_id: KnowledgeBaseId,
    body: KnowledgeDocumentCreateRequest,
    db: DbSession,
    admin: CurrentAdmin,
) -> KnowledgeDocument:
    """文書を登録する（status は pending）。埋め込みは裏の作業者が行う。

    アーカイブしたナレッジにも登録できる。
    """
    _get_knowledge_base_or_404(db, knowledge_base_id)
    try:
        document = knowledge_documents_service.create_document(
            db, knowledge_base_id, body.name, body.content, admin
        )
    except knowledge_documents_service.UnsupportedDocumentTypeError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=UNSUPPORTED_DOCUMENT_TYPE_DETAIL
        ) from None
    except knowledge_documents_service.DocumentNameTakenError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=DOCUMENT_NAME_TAKEN_DETAIL
        ) from None
    return KnowledgeDocument.model_validate(document)


@router.delete(
    "/{knowledge_base_id}/documents/{document_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=_DOCUMENT_NOT_FOUND_RESPONSE,
)
def delete_document(
    knowledge_base_id: KnowledgeBaseId, document_id: DocumentId, actor: CurrentAdmin, db: DbSession
) -> Response:
    """文書とチャンクを削除する。埋め込みの途中でも削除できる。"""
    document = _get_document_or_404(db, knowledge_base_id, document_id)
    knowledge_documents_service.delete_document(db, actor, document)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{knowledge_base_id}/documents/{document_id}/retry",
    response_model=KnowledgeDocument,
    responses={
        **_DOCUMENT_NOT_FOUND_RESPONSE,
        409: {"description": "error でない文書"},
    },
)
def retry_document(
    knowledge_base_id: KnowledgeBaseId,
    document_id: DocumentId,
    body: KnowledgeDocumentRetryRequest,
    actor: CurrentAdmin,
    db: DbSession,
) -> KnowledgeDocument:
    """error の文書を pending に戻し、埋め込みをやり直す。"""
    document = _get_document_or_404(db, knowledge_base_id, document_id)
    try:
        document = knowledge_documents_service.retry_document(db, actor, document)
    except knowledge_documents_service.DocumentNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=DOCUMENT_NOT_FOUND_DETAIL
        ) from None
    except knowledge_documents_service.DocumentNotRetryableError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=DOCUMENT_NOT_RETRYABLE_DETAIL
        ) from None
    return KnowledgeDocument.model_validate(document)
