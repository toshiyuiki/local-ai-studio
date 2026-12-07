"""管理者の API のうち、画像ライブラリ・画像・プロジェクトへの割り当てのリクエスト・レスポンスの型。

型の名前は、frontend の型（types.gen.ts）の名前になる。schemas/admin.py から分けた
（08_backend_additions.md の「12.」の②）。
"""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from app.db.base import BIGINT_MAX
from app.models.image_library import IMAGE_LIBRARY_NAME_MAX_LENGTH, LIBRARY_IMAGE_NAME_MAX_LENGTH
from app.schemas.validators import (
    StrictBase64Bytes,
    omittable,
    reject_nul,
    reject_path_separators,
)

# ---- 画像ライブラリ（25_api_image_search.md の「3.」） ----

# 画像ライブラリの説明の最大の長さ（ナレッジと同じ）
IMAGE_LIBRARY_DESCRIPTION_MAX_LENGTH = 1000
# プロジェクトに割り当てる画像ライブラリを、一度に設定できる数
PROJECT_IMAGE_LIBRARIES_MAX_COUNT = 50

ImageLibraryName = Annotated[
    str, Field(min_length=1, max_length=IMAGE_LIBRARY_NAME_MAX_LENGTH), AfterValidator(reject_nul)
]
ImageLibraryDescription = Annotated[
    str, Field(max_length=IMAGE_LIBRARY_DESCRIPTION_MAX_LENGTH), AfterValidator(reject_nul)
]
LibraryImageName = Annotated[
    str,
    Field(min_length=1, max_length=LIBRARY_IMAGE_NAME_MAX_LENGTH),
    AfterValidator(reject_nul),
    AfterValidator(reject_path_separators),
]
ImageLibraryIdValue = Annotated[int, Field(ge=1, le=BIGINT_MAX)]


class ImageLibrary(BaseModel):
    """画像ライブラリの情報（管理者向け）。"""

    id: int
    name: str
    description: str
    is_archived: bool
    # 画像の数（状態を問わない）
    image_count: int
    # 割り当てているプロジェクトの数（アーカイブしたプロジェクトも含む）
    project_count: int
    created_at: datetime
    updated_at: datetime


class ImageLibraryCreate(BaseModel):
    """画像ライブラリの作成のリクエスト。説明を省略したら空。"""

    name: ImageLibraryName
    description: ImageLibraryDescription = ""


class ImageLibraryUpdate(BaseModel):
    """画像ライブラリの変更のリクエスト。送った項目だけを変える。"""

    name: ImageLibraryName = omittable()
    description: ImageLibraryDescription = omittable()
    is_archived: bool = omittable()


LibraryImageStatus = Literal["pending", "processing", "ready", "error"]


class LibraryImage(BaseModel):
    """ライブラリの画像の情報（画像のバイト列・サムネイル・特徴は含めない）。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    # 元の画像の形式（中身から決めたもの）
    content_type: Literal["image/jpeg", "image/png", "image/webp"]
    # 元の画像のバイト数
    byte_size: int
    # 幅・高さ（ready になるまで null）
    width: int | None
    height: int | None
    status: LibraryImageStatus
    # error のときの理由（それ以外は null）
    error_message: str | None
    created_at: datetime
    # 状態が変わった日時
    updated_at: datetime


class LibraryImageCreate(BaseModel):
    """画像の登録のリクエスト。画面で画像を base64 にして、名前と一緒に1枚ずつ送る。"""

    name: LibraryImageName
    # 画像のファイルの base64（RFC 4648、改行なし。data: で始まる形は 422）。
    # 戻したバイト列の大きさ・形式は、サービスで確かめる（400）
    data: StrictBase64Bytes


class ProjectImageLibrary(BaseModel):
    """プロジェクトに割り当てた画像ライブラリ。"""

    id: int
    name: str
    is_archived: bool
    # 割り当てた日時
    created_at: datetime


class ProjectImageLibrariesUpdate(BaseModel):
    """プロジェクトに割り当てる画像ライブラリの設定のリクエスト。送った一覧でまとめて置き換える。"""

    library_ids: list[ImageLibraryIdValue] = Field(max_length=PROJECT_IMAGE_LIBRARIES_MAX_COUNT)
