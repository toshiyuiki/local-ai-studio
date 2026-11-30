"""プロジェクトで許可する画像生成モデル・LoRA（project_image_models・project_loras）の取得と設定。

2つのテーブルは同じ形のため、どちらのテーブルを使うかを引数（table）で受け取る。
決まりは LLM の許可（app/services/llm_models.py）と同じ（23_api_image.md の「3.」）。
"""

from collections.abc import Sequence
from collections.abc import Set as AbstractSet

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.models import Project, ProjectImageModel, ProjectLora
from app.models.audit import AuditAction
from app.services.audit import Actor, allowance_detail, record_audit
from app.services.auth import now

# 許可のテーブル（画像生成モデルか LoRA）
AllowanceTable = type[ProjectImageModel] | type[ProjectLora]
AllowanceRow = ProjectImageModel | ProjectLora


def list_allowed(db: Session, table: AllowanceTable, project_id: int) -> Sequence[AllowanceRow]:
    """プロジェクトで許可しているもの（画像生成モデルか LoRA）を、名前の順に返す。"""
    return db.scalars(
        select(table).where(table.project_id == project_id).order_by(table.name)
    ).all()


def allowed_names(db: Session, table: AllowanceTable, project_id: int) -> list[str]:
    """プロジェクトで許可しているものの名前を、名前の順に返す。"""
    return [row.name for row in list_allowed(db, table, project_id)]


def count_projects_by_name(db: Session, table: AllowanceTable) -> dict[str, int]:
    """名前ごとに、許可しているプロジェクトの数（アーカイブしたものも含む）を返す。"""
    rows = db.execute(select(table.name, func.count()).group_by(table.name)).all()
    return {name: count for name, count in rows}


def replace_allowed(
    db: Session,
    actor: Actor,
    table: AllowanceTable,
    project_id: int,
    names: Sequence[str],
    verified: AbstractSet[str],
) -> Sequence[AllowanceRow]:
    """プロジェクトで許可するもの（画像生成モデルか LoRA）を、names でまとめて置き換える。

    今も許可しているものは、許可した日時をそのまま残す。
    ComfyUI にあるかの確認は、呼び出し側で先に行い、確かめた名前を verified に渡す。
    ロックを取ったあとに読み直した許可から見て、新しく追加するものが verified にないときは
    ConcurrentChangeError（呼び出し側が確かめたあとに、ほかの設定で許可が外された場合）。
    追加・削除があれば、操作ログ（admin.project_image_models.update・
    admin.project_loras.update）を記録する。
    """
    # 同時に来た設定のリクエストが、同じ行を追加して主キーの違反にならないよう、
    # プロジェクトの行をロックしてから置き換える。外部キーの確認（メンバーの追加など）とは
    # ぶつからないよう、FOR NO KEY UPDATE にする（LLM の許可と同じ）
    db.execute(select(Project.id).where(Project.id == project_id).with_for_update(key_share=True))
    wanted = set(names)
    current = set(allowed_names(db, table, project_id))
    added = wanted - current
    if not added <= verified:
        db.rollback()
        raise ConcurrentChangeError
    removed = current - wanted
    if removed:
        db.execute(delete(table).where(table.project_id == project_id, table.name.in_(removed)))
    created_at = now()
    for name in sorted(added):
        db.add(table(project_id=project_id, name=name, created_at=created_at))
    detail = allowance_detail(current, wanted)
    if detail is not None:
        # 追加・削除がどちらもなければ記録しない
        action: AuditAction = (
            "admin.project_loras.update"
            if table is ProjectLora
            else "admin.project_image_models.update"
        )
        record_audit(db, actor, action, project_id=project_id, detail=detail)
    db.commit()
    return list_allowed(db, table, project_id)


class ConcurrentChangeError(Exception):
    """同時に来たほかの設定と重なり、ComfyUI で確かめていないものを新しく許可することになった。"""
