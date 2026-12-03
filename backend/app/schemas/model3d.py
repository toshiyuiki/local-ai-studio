"""3D モデルの API（/api/projects/{project_id}/model3d-items...）の型。

型の名前は、frontend の型（types.gen.ts）の名前になる（26_api_model3d.md の「7.」の表）。
"""

from datetime import datetime
from typing import Annotated, Self

from pydantic import AfterValidator, BaseModel, Field, StringConstraints

from app.models import Model3dItem as Model3dItemRow
from app.models.model3d import MODEL3D_SCRIPT_MAX_LENGTH, MODEL3D_TITLE_MAX_LENGTH
from app.schemas.validators import reject_nul


def _reject_blank(value: str) -> str:
    """空白だけの文字列を拒む（422）。"""
    if not value.strip():
        raise ValueError("空白だけの台本は送れません")
    return value


# 名前（前後の空白を取り除いてから 0〜100 文字）
Model3dTitle = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=MODEL3D_TITLE_MAX_LENGTH),
    AfterValidator(reject_nul),
]
# 台本（1〜20,000 文字。空白だけは 422）
Model3dScript = Annotated[
    str,
    Field(min_length=1, max_length=MODEL3D_SCRIPT_MAX_LENGTH),
    AfterValidator(reject_nul),
    AfterValidator(_reject_blank),
]


class Model3dItemSummary(BaseModel):
    """3D モデルの情報（一覧。台本を含めない）。"""

    id: int
    # 名前（空なら画面で「（名前なし）」）
    title: str
    # 外形の寸法（メートル。x・y・z）
    size: list[float]
    vertex_count: int
    face_count: int
    # つながっていない部品の数（2 以上なら画面で知らせる）
    components: int
    # すき間のない立体か
    watertight: bool
    # Forma の注意（英文）
    warnings: list[str]
    # GLB の大きさ（バイト）
    glb_size: int
    elapsed_ms: int
    forma_version: str
    created_at: datetime

    @classmethod
    def from_row(cls, item: Model3dItemRow) -> Self:
        return cls(
            id=item.id,
            title=item.title,
            size=[item.size_x, item.size_y, item.size_z],
            vertex_count=item.vertex_count,
            face_count=item.face_count,
            components=item.components,
            watertight=item.watertight,
            warnings=list(item.warnings),
            glb_size=item.glb_size,
            elapsed_ms=item.elapsed_ms,
            forma_version=item.forma_version,
            created_at=item.created_at,
        )


class Model3dItem(Model3dItemSummary):
    """3D モデルの情報（台本を含む）。"""

    script: str

    @classmethod
    def from_row(cls, item: Model3dItemRow) -> Self:
        summary = Model3dItemSummary.from_row(item)
        return cls(**summary.model_dump(), script=item.script)


class Model3dItemCreateRequest(BaseModel):
    """3D モデルの作成のリクエスト。"""

    # 省略したら空
    title: Model3dTitle = ""
    script: Model3dScript


class Model3dItemUpdateRequest(BaseModel):
    """3D モデルの名前の変更のリクエスト（台本は変えられない）。"""

    title: Model3dTitle
