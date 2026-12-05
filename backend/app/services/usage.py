"""利用量の集計（24_api_usage_audit.md の「2.」「7.」）。

集計用のテーブルは作らず、messages（conversations）・image_generations・generated_images から、
見るたびに SQL で集計する（GROUP BY project_id, user_id）。
/api/admin/usage と /api/auth/me/usage で同じ summarize_usage を使う
（自分の分は user_id を固定する）。

- 期間は、それぞれの行の created_at で決める（from を含み、to を含まない）
- 削除した会話・生成、アーカイブしたプロジェクト、無効にしたユーザー、メンバーから外れた
  ユーザーの分も数える（使った事実は変わらないため）
"""

from dataclasses import dataclass, fields
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    ColumnElement,
    Select,
    and_,
    cast,
    func,
    literal_column,
    or_,
    select,
    union_all,
)
from sqlalchemy.orm import Session

from app.models import Conversation, GeneratedImage, ImageGeneration, Message, Project, User
from app.models.chat import KIND_CHAT, KIND_RAG, ROLE_ASSISTANT, ROLE_USER
from app.models.generation import GENERATION_STATUS_COMPLETED


@dataclass(frozen=True)
class UsageFilter:
    """利用量の集計の条件。期間は必須。project_id・user_id は None なら絞り込まない。"""

    from_: datetime
    to: datetime
    project_id: int | None = None
    user_id: int | None = None


@dataclass(frozen=True, kw_only=True)
class UsageCounts:
    """利用量の数（数え方は 24_api_usage_audit.md の「2.」）。"""

    # チャットの会話（kind が chat）の、ユーザーのメッセージの数（停止・エラーの送信も数える）
    chat_messages: int
    # RAG の会話（kind が rag）の、ユーザーのメッセージの数
    rag_messages: int
    # 応答（assistant）の prompt_tokens の合計（空は 0）
    prompt_tokens: int
    # 応答（assistant）の completion_tokens の合計（空は 0）
    completion_tokens: int
    # 完了した生成の数
    image_generations: int
    # 完了した生成の画像（generated_images の行）の数
    images: int


# 数の項目の名前（集計の列の名前にも使う）
COUNT_FIELDS = tuple(field.name for field in fields(UsageCounts))


@dataclass(frozen=True, kw_only=True)
class UsageEntry(UsageCounts):
    """「プロジェクト × ユーザー」の1行の利用量。名前は今のプロジェクト・ユーザーの値。"""

    project_id: int
    project_name: str
    user_id: int
    login_id: str
    display_name: str


@dataclass(frozen=True)
class UsageSummary:
    """利用量の行（プロジェクトの名前の順、同じプロジェクトの中はログイン ID の順）と合計。"""

    rows: list[UsageEntry]
    total: UsageCounts


def _zero(name: str) -> ColumnElement[int]:
    """集計しない項目の 0（UNION ALL で型をそろえるため bigint にする）。"""
    return cast(literal_column("0"), BigInteger).label(name)


def _count_columns(**counts: ColumnElement[int]) -> list[ColumnElement[int]]:
    """数の列を COUNT_FIELDS の順に並べる（UNION ALL で列の順をそろえるため）。

    指定した項目は、その式に項目の名前を付ける。指定しない項目は 0（_zero）にする。
    """
    unknown = counts.keys() - set(COUNT_FIELDS)
    if unknown:
        raise ValueError(f"数の項目ではありません: {sorted(unknown)}")
    return [counts[name].label(name) if name in counts else _zero(name) for name in COUNT_FIELDS]


def _in_period(column: ColumnElement[datetime], conditions: UsageFilter) -> ColumnElement[bool]:
    """期間の中か（from を含み、to を含まない）。"""
    return and_(column >= conditions.from_, column < conditions.to)


def _owner_conditions(
    project_column: ColumnElement[int], user_column: ColumnElement[int], conditions: UsageFilter
) -> list[ColumnElement[bool]]:
    """プロジェクト・ユーザーの絞り込みの条件。"""
    where: list[ColumnElement[bool]] = []
    if conditions.project_id is not None:
        where.append(project_column == conditions.project_id)
    if conditions.user_id is not None:
        where.append(user_column == conditions.user_id)
    return where


def _select_message_counts(conditions: UsageFilter) -> Select[tuple[int, ...]]:
    """チャット・RAG の送信数とトークン数（メッセージの created_at で期間を決める）。"""
    is_user = Message.role == ROLE_USER
    is_assistant = Message.role == ROLE_ASSISTANT
    return (
        select(
            Conversation.project_id,
            Conversation.user_id,
            *_count_columns(
                chat_messages=func.count().filter(and_(is_user, Conversation.kind == KIND_CHAT)),
                rag_messages=func.count().filter(and_(is_user, Conversation.kind == KIND_RAG)),
                # 空の行は 0 として足す（sum は空を飛ばし、行がなければ空になるため coalesce する）
                prompt_tokens=func.coalesce(
                    func.sum(Message.prompt_tokens).filter(is_assistant), 0
                ),
                completion_tokens=func.coalesce(
                    func.sum(Message.completion_tokens).filter(is_assistant), 0
                ),
            ),
        )
        .select_from(Message)
        .join(Conversation, Conversation.id == Message.conversation_id)
        .where(
            _in_period(Message.created_at, conditions),
            *_owner_conditions(Conversation.project_id, Conversation.user_id, conditions),
        )
        .group_by(Conversation.project_id, Conversation.user_id)
    )


def _select_generation_counts(conditions: UsageFilter) -> Select[tuple[int, ...]]:
    """完了した生成の数（生成の created_at で期間を決める）。"""
    return (
        select(
            ImageGeneration.project_id,
            ImageGeneration.user_id,
            *_count_columns(image_generations=func.count()),
        )
        .where(
            ImageGeneration.status == GENERATION_STATUS_COMPLETED,
            _in_period(ImageGeneration.created_at, conditions),
            *_owner_conditions(ImageGeneration.project_id, ImageGeneration.user_id, conditions),
        )
        .group_by(ImageGeneration.project_id, ImageGeneration.user_id)
    )


def _select_image_counts(conditions: UsageFilter) -> Select[tuple[int, ...]]:
    """完了した生成の画像の枚数（画像の行の created_at で期間を決める）。"""
    return (
        select(
            ImageGeneration.project_id,
            ImageGeneration.user_id,
            *_count_columns(images=func.count()),
        )
        .select_from(GeneratedImage)
        .join(ImageGeneration, ImageGeneration.id == GeneratedImage.generation_id)
        .where(
            ImageGeneration.status == GENERATION_STATUS_COMPLETED,
            _in_period(GeneratedImage.created_at, conditions),
            *_owner_conditions(ImageGeneration.project_id, ImageGeneration.user_id, conditions),
        )
        .group_by(ImageGeneration.project_id, ImageGeneration.user_id)
    )


def summarize_usage(db: Session, conditions: UsageFilter) -> UsageSummary:
    """期間の利用量を「プロジェクト × ユーザー」ごとに集計し、行と合計を返す。

    どれか1つでも 1 以上の値がある組だけを返す。
    """
    parts = union_all(
        _select_message_counts(conditions),
        _select_generation_counts(conditions),
        _select_image_counts(conditions),
    ).subquery()
    # sum は numeric を返すため、bigint にそろえる
    sums = [cast(func.sum(parts.c[name]), BigInteger).label(name) for name in COUNT_FIELDS]
    grouped = (
        select(parts.c.project_id, parts.c.user_id, *sums)
        .group_by(parts.c.project_id, parts.c.user_id)
        .having(or_(*(func.sum(parts.c[name]) > 0 for name in COUNT_FIELDS)))
        .subquery()
    )
    query = (
        select(
            grouped,
            Project.name.label("project_name"),
            User.login_id,
            User.display_name,
        )
        .join(Project, Project.id == grouped.c.project_id)
        .join(User, User.id == grouped.c.user_id)
        # 名前が同じときも順番が変わらないよう、最後に ID の順にする
        .order_by(Project.name, User.login_id, grouped.c.project_id, grouped.c.user_id)
    )
    rows = [
        UsageEntry(
            project_id=row.project_id,
            project_name=row.project_name,
            user_id=row.user_id,
            login_id=row.login_id,
            display_name=row.display_name,
            **{name: int(row._mapping[name]) for name in COUNT_FIELDS},
        )
        for row in db.execute(query)
    ]
    total = UsageCounts(**{name: sum(getattr(row, name) for row in rows) for name in COUNT_FIELDS})
    return UsageSummary(rows=rows, total=total)
