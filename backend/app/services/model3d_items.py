"""3D モデルの保存・一覧・名前の変更・削除（26_api_model3d.md の「4.」、36_data_model3d.md）。

3D モデルは「プロジェクト × ユーザー」に保存し、本人だけが見られる（管理者も、ほかのユーザーの
3D モデルは見られない）。作るのに成功したものだけを保存する。
"""

from collections.abc import Sequence

from sqlalchemy import ColumnElement, select, update
from sqlalchemy.orm import InstrumentedAttribute, Session, undefer

from app.models import Model3dItem
from app.services.audit import Actor, actor_user_id, record_audit
from app.services.auth import now
from app.services.forma_runner import FormaEvalResult


def _my_items_conditions(project_id: int, user_id: int) -> tuple[ColumnElement[bool], ...]:
    """このプロジェクトの自分の 3D モデルで、削除していないものの条件。"""
    return (
        Model3dItem.project_id == project_id,
        Model3dItem.user_id == user_id,
        Model3dItem.deleted_at.is_(None),
    )


def _my_item_conditions(
    project_id: int, user_id: int, item_id: int
) -> tuple[ColumnElement[bool], ...]:
    """このプロジェクトの自分の 3D モデル（item_id のもの）で、削除していないものの条件。"""
    return (Model3dItem.id == item_id, *_my_items_conditions(project_id, user_id))


def list_items(db: Session, project_id: int, user_id: int) -> Sequence[Model3dItem]:
    """自分の 3D モデル（削除したものを除く）を、新しい順（id の大きい順）に返す。

    台本・GLB・プレビューは読まない（deferred）。
    """
    return db.scalars(
        select(Model3dItem)
        .where(*_my_items_conditions(project_id, user_id))
        .order_by(Model3dItem.id.desc())
    ).all()


def get_item(
    db: Session, project_id: int, user_id: int, item_id: int, *, with_script: bool = True
) -> Model3dItem | None:
    """このプロジェクトの自分の 3D モデルで、削除していないものを返す。なければ None。

    with_script が True なら台本も読む（False なら読まない。削除のように台本を使わないとき）。
    GLB・プレビューは読まない。
    """
    query = select(Model3dItem).where(*_my_item_conditions(project_id, user_id, item_id))
    if with_script:
        query = query.options(undefer(Model3dItem.script))
    return db.scalars(query).one_or_none()


def _get_file(
    db: Session,
    column: InstrumentedAttribute[bytes],
    project_id: int,
    user_id: int,
    item_id: int,
) -> bytes | None:
    """自分の削除していない 3D モデルのファイル（GLB・プレビュー）のバイト列。なければ None。"""
    return db.scalars(
        select(column).where(*_my_item_conditions(project_id, user_id, item_id))
    ).one_or_none()


def get_glb(db: Session, project_id: int, user_id: int, item_id: int) -> bytes | None:
    """自分の削除していない 3D モデルの GLB のバイト列。なければ None。"""
    return _get_file(db, Model3dItem.glb, project_id, user_id, item_id)


def get_preview(db: Session, project_id: int, user_id: int, item_id: int) -> bytes | None:
    """自分の削除していない 3D モデルのプレビューの PNG のバイト列。なければ None。"""
    return _get_file(db, Model3dItem.preview_png, project_id, user_id, item_id)


def create_item(
    db: Session, project_id: int, actor: Actor, title: str, script: str, result: FormaEvalResult
) -> Model3dItem:
    """forma-runner で作った 3D モデルを保存し、操作ログ（model3d.item.create）を記録する。"""
    size_x, size_y, size_z = result.size
    item = Model3dItem(
        project_id=project_id,
        user_id=actor_user_id(actor),
        title=title,
        script=script,
        glb=result.glb,
        glb_size=len(result.glb),
        preview_png=result.preview_png,
        size_x=size_x,
        size_y=size_y,
        size_z=size_z,
        vertex_count=result.vertex_count,
        face_count=result.face_count,
        components=result.components,
        watertight=result.watertight,
        warnings=list(result.warnings),
        elapsed_ms=result.elapsed_ms,
        forma_version=result.forma_version,
        created_at=now(),
    )
    db.add(item)
    # 操作ログに 3D モデルの ID を入れるため、先にフラッシュする
    db.flush()
    record_audit(
        db,
        actor,
        "model3d.item.create",
        project_id=project_id,
        target_type="model3d_item",
        target_id=item.id,
        detail={"glb_size": item.glb_size},
    )
    db.commit()
    return item


def rename_item(db: Session, actor: Actor, item: Model3dItem, title: str) -> Model3dItem:
    """3D モデルの名前を変える。操作ログには、名前を入れない。"""
    item.title = title
    record_audit(
        db,
        actor,
        "model3d.item.update",
        project_id=item.project_id,
        target_type="model3d_item",
        target_id=item.id,
    )
    db.commit()
    return item


def delete_item(db: Session, actor: Actor, item: Model3dItem) -> None:
    """3D モデルを削除する（削除した日時を入れるだけで、データは残す）。"""
    result = db.execute(
        update(Model3dItem)
        .where(Model3dItem.id == item.id, Model3dItem.deleted_at.is_(None))
        .values(deleted_at=now())
    )
    # 確かめたあとに、同時に来たリクエストが先に削除していたら（変えた行がなければ）記録しない
    if result.rowcount:
        record_audit(
            db,
            actor,
            "model3d.item.delete",
            project_id=item.project_id,
            target_type="model3d_item",
            target_id=item.id,
        )
    db.commit()
