"""RAG の会話で使う処理（22_api_rag.md の「6.」）。

ナレッジの確認、チャンクの検索、システムプロンプトの作成。
"""

from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Document, DocumentChunk, KnowledgeBase
from app.models.knowledge import DOCUMENT_STATUS_READY
from app.services.knowledge_bases import select_available_knowledge_bases

# 検索で探すチャンクの数
SEARCH_LIMIT = 4

# LLM に送るシステムプロンプト（{documents} に参考文書を入れる）
SYSTEM_PROMPT_TEMPLATE = (
    "あなたは社内文書をもとに回答するアシスタントです。\n"
    "次の「参考文書」の内容だけを根拠に、日本語で回答してください。\n"
    "参考文書に答えが書かれていないときは「文書に記載がありません」と答えてください。\n"
    "\n"
    "参考文書：\n"
    "{documents}"
)
# 探したチャンクが0件のときの参考文書
NO_DOCUMENTS_TEXT = "（該当する文書はありません）"


@dataclass(frozen=True)
class FoundSource:
    """検索で見つかったチャンク（順位の順に並べて使う。根拠として保存する）。"""

    document_id: int
    document_name: str
    chunk_index: int
    content: str


def get_available_knowledge_base(
    db: Session, project_id: int, knowledge_base_id: int
) -> KnowledgeBase | None:
    """プロジェクトに割り当てた、アーカイブしていないナレッジを返す。違えば None。"""
    return db.scalars(
        select_available_knowledge_bases(project_id).where(KnowledgeBase.id == knowledge_base_id)
    ).one_or_none()


def get_knowledge_bases(db: Session, knowledge_base_ids: Sequence[int]) -> dict[int, KnowledgeBase]:
    """ID ごとのナレッジを返す（割り当て・アーカイブは問わない。会話の情報に名前を入れるため）。"""
    if not knowledge_base_ids:
        return {}
    rows = db.scalars(
        select(KnowledgeBase).where(KnowledgeBase.id.in_(set(knowledge_base_ids)))
    ).all()
    return {kb.id: kb for kb in rows}


def search_chunks(
    db: Session, knowledge_base_id: int, embedding: Sequence[float], limit: int = SEARCH_LIMIT
) -> list[FoundSource]:
    """ナレッジの ready の文書のチャンクから、コサイン距離の近い順に limit 件を探す。

    索引は使わず、ナレッジのすべてのチャンクとの距離を計算する（32_data_rag.md）。
    距離が同じときは、チャンクの ID の順にする（結果を決まった順にするため）。
    """
    distance = DocumentChunk.embedding.cosine_distance(list(embedding))
    rows = db.execute(
        select(Document.id, Document.name, DocumentChunk.chunk_index, DocumentChunk.content)
        .join(Document, Document.id == DocumentChunk.document_id)
        .where(
            Document.knowledge_base_id == knowledge_base_id,
            Document.status == DOCUMENT_STATUS_READY,
        )
        .order_by(distance, DocumentChunk.id)
        .limit(limit)
    ).all()
    return [
        FoundSource(
            document_id=document_id,
            document_name=document_name,
            chunk_index=chunk_index,
            content=content,
        )
        for document_id, document_name, chunk_index, content in rows
    ]


def build_system_prompt(sources: Sequence[FoundSource]) -> str:
    """LLM に送るシステムプロンプトを作る。

    参考文書は、探したチャンクを順位の順に「[1] 文書名\\nチャンクの文字列」の形で、
    空行を挟んでつないだもの。0件なら「（該当する文書はありません）」。
    """
    if sources:
        documents = "\n\n".join(
            f"[{rank}] {source.document_name}\n{source.content}"
            for rank, source in enumerate(sources, start=1)
        )
    else:
        documents = NO_DOCUMENTS_TEXT
    return SYSTEM_PROMPT_TEMPLATE.format(documents=documents)
