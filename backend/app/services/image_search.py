"""画像検索とライブラリの画像の取得（利用者向け。25_api_image_search.md の「6.」「7.」）。

問い合わせの画像の特徴は、API が image-embedder で作ってから search に渡す。
問い合わせの画像と結果は保存しない（35_data_image_search.md の「検索の記録」）。
"""

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import ColumnElement, Float, Numeric, cast, func, literal, select
from sqlalchemy.orm import Session

from app.models import LibraryImage
from app.models.image_library import (
    LIBRARY_IMAGE_STATUS_READY,
    SEARCH_MODE_CHARACTER,
    SearchMode,
)
from app.services.audit import Actor, record_audit
from app.services.image_embedder import ImageEmbedding
from app.services.image_libraries import (
    is_available_image_library,
    select_available_image_library_ids,
)
from app.services.library_images import ImageContent

# スコアの小数の桁数
SCORE_DIGITS = 3


@dataclass(frozen=True)
class FoundImage:
    """検索で見つかった画像（スコアの高い順に並べて使う）。"""

    image_id: int
    name: str
    width: int
    height: int
    # 「1 − コサイン距離」を小数第 3 位まで
    score: float
    # 類似画像の検索で、スコアがしきい値以上（同じキャラの検索では常に False）
    is_near_duplicate: bool


@dataclass(frozen=True)
class SearchOutcome:
    """検索の結果。"""

    # 比べた画像の数（ライブラリの ready の画像の数）
    searched_count: int
    results: list[FoundImage]


def query_embedding(mode: SearchMode, embedding: ImageEmbedding) -> list[float]:
    """問い合わせの画像の特徴のうち、検索の種類に合ったもの。

    character なら CLIP の特徴（character_embedding の列と比べる）、similar なら DINOv2 の特徴
    （similar_embedding の列と比べる。search の列の選び方と対にする）。
    """
    return embedding.character if mode == SEARCH_MODE_CHARACTER else embedding.similar


def score_expression(distance: ColumnElement[float]) -> ColumnElement[Decimal]:
    """コサイン距離から「1 − コサイン距離」を小数第 3 位までにする SQL の式。

    並び順・応答の score・「ほぼ同じ」の印を同じ値で決めるため、丸めは DB の中で 1 回だけ行う
    （Python の round と numeric の round は、端数の扱いが違うことがあるため）。
    numeric には -0 がないので、応答に -0.0 は出ない。
    """
    return func.round(cast(literal(1.0, Float) - distance, Numeric), SCORE_DIGITS)


def search(
    db: Session,
    actor: Actor,
    *,
    project_id: int,
    library_id: int,
    mode: SearchMode,
    embedding: Sequence[float],
    limit: int,
    threshold: float | None,
) -> SearchOutcome:
    """ライブラリの ready の画像から、問い合わせの特徴とコサイン距離の近い順に limit 件を探す。

    - mode に合った列（character なら character_embedding、similar なら similar_embedding）で比べる
    - 丸めたスコアの高い順に並べ、スコアが同じときは画像の ID の小さい順にする
    - threshold を渡したとき（類似画像の検索）は、スコアがしきい値以上の結果に印を付ける。
      並び順・応答の score・印は、どれも丸めたスコアで決める（食い違わないようにするため）
    - 索引は使わず、ライブラリの ready の画像すべてとの距離を計算する（35_data_image_search.md）

    image-embedder を待つ間にライブラリが使えなくなっていたら（割り当てを外した・アーカイブした）
    LibraryNotAvailableError。結果を返せたときは、操作ログ（image_search.search）を記録して
    コミットする。
    """
    if not is_available_image_library(db, project_id, library_id):
        db.rollback()
        raise LibraryNotAvailableError
    column = (
        LibraryImage.character_embedding
        if mode == SEARCH_MODE_CHARACTER
        else LibraryImage.similar_embedding
    )
    ready_in_library = (
        LibraryImage.library_id == library_id,
        LibraryImage.status == LIBRARY_IMAGE_STATUS_READY,
    )
    searched_count = (
        db.scalar(select(func.count()).select_from(LibraryImage).where(*ready_in_library)) or 0
    )
    results: list[FoundImage] = []
    if searched_count:
        score_column = score_expression(column.cosine_distance(list(embedding))).label("score")
        rows = db.execute(
            select(
                LibraryImage.id,
                LibraryImage.name,
                LibraryImage.width,
                LibraryImage.height,
                score_column,
            )
            .where(*ready_in_library)
            .order_by(score_column.desc(), LibraryImage.id)
            .limit(limit)
        ).all()
        for image_id, name, width, height, rounded_score in rows:
            score = float(rounded_score)
            results.append(
                FoundImage(
                    image_id=image_id,
                    name=name,
                    width=width,
                    height=height,
                    score=score,
                    is_near_duplicate=threshold is not None and score >= threshold,
                )
            )
    record_audit(
        db,
        actor,
        "image_search.search",
        project_id=project_id,
        target_type="image_library",
        target_id=library_id,
        detail={"mode": mode, "result_count": len(results)},
    )
    db.commit()
    return SearchOutcome(searched_count=searched_count, results=results)


def _project_library_image_conditions(
    project_id: int, image_id: int
) -> tuple[ColumnElement[bool], ...]:
    """プロジェクトで使えるライブラリの ready の画像を選ぶ条件。"""
    return (
        LibraryImage.id == image_id,
        LibraryImage.status == LIBRARY_IMAGE_STATUS_READY,
        LibraryImage.library_id.in_(select_available_image_library_ids(project_id)),
    )


def get_thumbnail(db: Session, project_id: int, image_id: int) -> bytes | None:
    """プロジェクトで使えるライブラリの ready の画像のサムネイル（WebP）。違えば None。"""
    conditions = _project_library_image_conditions(project_id, image_id)
    return db.scalar(select(LibraryImage.thumbnail).where(*conditions))


def get_original(db: Session, project_id: int, image_id: int) -> ImageContent | None:
    """プロジェクトで使えるライブラリの ready の画像の、元の画像と形式。違えば None。"""
    row = db.execute(
        select(LibraryImage.data, LibraryImage.content_type).where(
            *_project_library_image_conditions(project_id, image_id)
        )
    ).one_or_none()
    if row is None:
        return None
    return ImageContent(data=row.data, content_type=row.content_type)


class LibraryNotAvailableError(Exception):
    """ライブラリが、プロジェクトに割り当てた、アーカイブしていないものでない。"""
