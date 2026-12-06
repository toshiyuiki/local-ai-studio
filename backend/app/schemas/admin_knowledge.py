"""管理者の API のうち、ナレッジ・文書・プロジェクトへの割り当てのリクエスト・レスポンスの型。

型の名前は、frontend の型（types.gen.ts）の名前になる。schemas/admin.py から分けた
（04_backend_base.md の「20.」の②）。
"""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from app.db.base import BIGINT_MAX
from app.models.knowledge import DOCUMENT_NAME_MAX_LENGTH, KNOWLEDGE_BASE_NAME_MAX_LENGTH
from app.schemas.validators import (
    blank_rejector,
    omittable,
    reject_nul,
    reject_path_separators,
)

# ---- ナレッジ（22_api_rag.md の「3.」） ----

# 文書の本文の最大の文字数
DOCUMENT_CONTENT_MAX_LENGTH = 300_000
# プロジェクトに割り当てるナレッジを、一度に設定できる数
PROJECT_KNOWLEDGE_BASES_MAX_COUNT = 50

# ナレッジの説明の最大の長さ（22_api_rag.md の「3.」）
KNOWLEDGE_BASE_DESCRIPTION_MAX_LENGTH = 1000


# 空白・改行だけの文字列を拒む（422）
_reject_blank = blank_rejector("空白・改行だけの文字列は登録できません")


KnowledgeBaseName = Annotated[
    str, Field(min_length=1, max_length=KNOWLEDGE_BASE_NAME_MAX_LENGTH), AfterValidator(reject_nul)
]
KnowledgeBaseDescription = Annotated[
    str, Field(max_length=KNOWLEDGE_BASE_DESCRIPTION_MAX_LENGTH), AfterValidator(reject_nul)
]
DocumentName = Annotated[
    str,
    Field(min_length=1, max_length=DOCUMENT_NAME_MAX_LENGTH),
    AfterValidator(reject_nul),
    AfterValidator(reject_path_separators),
]
# 文字数の確認は、改行をそろえる前の文字列で行う（画面の確認と同じ文字列で数えるため）
DocumentContent = Annotated[
    str,
    Field(min_length=1, max_length=DOCUMENT_CONTENT_MAX_LENGTH),
    AfterValidator(reject_nul),
    AfterValidator(_reject_blank),
]
KnowledgeBaseIdValue = Annotated[int, Field(ge=1, le=BIGINT_MAX)]


class AdminKnowledgeBase(BaseModel):
    """ナレッジの情報（管理者向け）。"""

    id: int
    name: str
    description: str
    is_archived: bool
    # 文書の数（状態を問わない）
    document_count: int
    # 割り当てているプロジェクトの数（アーカイブしたプロジェクトも含む）
    project_count: int
    created_at: datetime
    updated_at: datetime


class KnowledgeBaseCreateRequest(BaseModel):
    """ナレッジの作成のリクエスト。説明を省略したら空。"""

    name: KnowledgeBaseName
    description: KnowledgeBaseDescription = ""


class KnowledgeBaseUpdateRequest(BaseModel):
    """ナレッジの変更のリクエスト。送った項目だけを変える。"""

    name: KnowledgeBaseName = omittable()
    description: KnowledgeBaseDescription = omittable()
    is_archived: bool = omittable()


DocumentStatus = Literal["pending", "processing", "ready", "error"]


class KnowledgeDocument(BaseModel):
    """文書の情報（本文は含めない）。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    # 本文の文字数
    char_count: int
    # 作ったチャンクの数（ready になるまで 0）
    chunk_count: int
    status: DocumentStatus
    # error のときの理由（それ以外は null）
    error_message: str | None
    created_at: datetime
    # 状態が変わった日時
    updated_at: datetime


class KnowledgeDocumentCreateRequest(BaseModel):
    """文書の登録のリクエスト。画面でファイルをテキストとして読み、名前と本文を送る。"""

    name: DocumentName
    content: DocumentContent


class KnowledgeDocumentRetryRequest(BaseModel):
    """文書の埋め込みのやり直しのリクエスト（項目なし。本文は {}）。"""


class ProjectKnowledgeBase(BaseModel):
    """プロジェクトに割り当てたナレッジ。"""

    id: int
    name: str
    is_archived: bool
    # 割り当てた日時
    created_at: datetime


class ProjectKnowledgeBasesUpdateRequest(BaseModel):
    """プロジェクトに割り当てるナレッジの設定のリクエスト。送った一覧で、まとめて置き換える。"""

    knowledge_base_ids: list[KnowledgeBaseIdValue] = Field(
        max_length=PROJECT_KNOWLEDGE_BASES_MAX_COUNT
    )
