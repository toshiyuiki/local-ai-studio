"""画像検索の API（/api/projects/{project_id}/image-search）の型。

型の名前は、frontend の型（types.gen.ts）の名前になる（25_api_image_search.md の「9.」の表）。
"""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.db.base import BIGINT_MAX
from app.models.image_library import SearchMode
from app.schemas.validators import StrictBase64Bytes

# 検索の結果の件数（25_api_image_search.md の「6.」）
IMAGE_SEARCH_LIMIT_DEFAULT = 20
IMAGE_SEARCH_LIMIT_MAX = 50


class ImageSearchRequest(BaseModel):
    """画像検索のリクエスト。"""

    # プロジェクトに割り当てた、アーカイブしていないライブラリ（違えば 400）
    library_id: int = Field(ge=1, le=BIGINT_MAX)
    # character：同じキャラ（CLIP）、similar：類似画像（DINOv2）。ほかは 422
    mode: SearchMode
    # 問い合わせの画像の base64（RFC 4648、改行なし。data: で始まる形は 422）。
    # 戻したバイト列の大きさ・形式は、登録と同じ関数で確かめる（400）
    image: StrictBase64Bytes
    # 結果の最大の件数（1〜50。省略したら 20）
    limit: int = Field(default=IMAGE_SEARCH_LIMIT_DEFAULT, ge=1, le=IMAGE_SEARCH_LIMIT_MAX)


class ImageSearchResult(BaseModel):
    """検索の結果の1行（ライブラリの ready の画像）。"""

    image_id: int
    name: str
    width: int
    height: int
    # 「1 − コサイン距離」（-1〜1。小数第 3 位まで）
    score: float
    # similar のときだけ、score がしきい値以上なら true。character のときは常に false
    is_near_duplicate: bool


class ImageSearchResponse(BaseModel):
    """画像検索の応答。"""

    mode: SearchMode
    # similar のときはしきい値（IMAGE_SIMILAR_THRESHOLD）、character のときは null
    threshold: float | None
    # 比べた画像の数（ライブラリの ready の画像の数）。0 なら results は空
    searched_count: int
    # スコアの高い順（同じなら画像の ID の小さい順）に limit 件まで
    results: list[ImageSearchResult]


class ProjectLibraryImage(BaseModel):
    """利用者が見るライブラリの画像の情報（ready の画像だけ。25_api_image_search.md の「11.」）。

    管理者の LibraryImage から、状態・エラー・形式・バイト数・更新日時を除いたもの。
    """

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    # ready の画像なので、幅・高さは必ずある
    width: int
    height: int
    created_at: datetime
