"""プロジェクトへの割り当ての置き換えで共通の処理（ナレッジ・画像ライブラリ。
08_backend_additions.md の「13.」の①）。

割り当てのテーブルと、割り当てるもののテーブルは、引数（AssignmentKind）で受け取る。
2 つの割り当ては、テーブル・例外・操作ログの名前のほかは同じ決まりのため、同じ処理で扱う。
LLM・画像生成モデル・LoRA の許可は、外部サービスで確かめる流れが違うので、ここでは扱わない。
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass

from sqlalchemy import delete, select
from sqlalchemy.orm import InstrumentedAttribute, Session

from app.db.commit import commit_or_raise
from app.models import (
    ImageLibrary,
    KnowledgeBase,
    Project,
    ProjectImageLibrary,
    ProjectKnowledgeBase,
)
from app.models.audit import AuditAction
from app.services.audit import Actor, allowance_detail, record_audit
from app.services.auth import now

# 割り当てのテーブルと、割り当てるもののテーブル
AssignmentTable = type[ProjectKnowledgeBase] | type[ProjectImageLibrary]
AssignedTable = type[KnowledgeBase] | type[ImageLibrary]


@dataclass(frozen=True)
class AssignmentKind:
    """割り当ての種類ごとに違うもの。"""

    # 割り当てのテーブル（project_id・<割り当てるものの ID>・created_at の列を持つ）
    table: AssignmentTable
    # 割り当てのテーブルの、割り当てるものの ID の列
    target_id: InstrumentedAttribute[int]
    # 割り当てるもののテーブル（id・name・is_archived の列を持つ）
    target: AssignedTable
    # 割り当てのテーブルの主キーの名前（同時に来た設定の違反を見分ける）
    primary_key: str
    # 存在しない ID（小さい順）・アーカイブ済みの名前（名前の順）から作る例外
    not_found_error: Callable[[list[int]], Exception]
    archived_error: Callable[[list[str]], Exception]
    # 同時に来たほかの設定と重なったときの例外
    concurrent_error: type[Exception]
    # 追加・削除があったときに記録する操作ログの操作
    audit_action: AuditAction


def replace_project_assignments(
    db: Session, actor: Actor, project_id: int, ids: Sequence[int], kind: AssignmentKind
) -> None:
    """プロジェクトに割り当てるものを、ids でまとめて置き換えてコミットする。

    今も割り当てているものは、割り当てた日時をそのまま残す。
    - 存在しない ID があれば kind.not_found_error
    - 新しく割り当てるものがアーカイブ済みなら kind.archived_error
      （今の割り当てを残すだけなら、アーカイブ済みでもよい）

    同時に来た設定のリクエストが、同じ行を追加して主キーの違反にならないよう、LLM の許可と同じく
    プロジェクトの行をロックしてから、今の割り当てを読んで確かめる。LLM と違い外部サービスを
    呼ばないため、確認もすべてロックの中で行う。新しく割り当てるものの行は、確認のあとに
    アーカイブされないよう FOR SHARE でロックする。それでも主キーの違反になったときは
    kind.concurrent_error（409）にする。
    追加・削除があれば、操作ログ（kind.audit_action）を記録する。
    """
    # 外部キーの確認（メンバーの追加など）とはぶつからないよう、FOR NO KEY UPDATE にする
    db.execute(select(Project.id).where(Project.id == project_id).with_for_update(key_share=True))
    wanted = list(dict.fromkeys(ids))  # 重なった ID を1つにまとめる
    current = set(
        db.scalars(select(kind.target_id).where(kind.table.project_id == project_id)).all()
    )
    added = [target_id for target_id in wanted if target_id not in current]
    if added:
        found = {
            row.id: row
            for row in db.scalars(
                select(kind.target)
                .where(kind.target.id.in_(added))
                .order_by(kind.target.id)
                .with_for_update(read=True)
                .execution_options(populate_existing=True)
            ).all()
        }
        missing = sorted(target_id for target_id in added if target_id not in found)
        if missing:
            db.rollback()
            raise kind.not_found_error(missing)
        archived = sorted(
            (found[target_id] for target_id in added if found[target_id].is_archived),
            key=lambda row: (row.name, row.id),
        )
        if archived:
            db.rollback()
            raise kind.archived_error([row.name for row in archived])
    removed = current - set(wanted)
    if removed:
        db.execute(
            delete(kind.table).where(
                kind.table.project_id == project_id,
                kind.target_id.in_(removed),
            )
        )
    created_at = now()
    for target_id in added:
        db.add(
            kind.table(
                project_id=project_id,
                **{kind.target_id.key: target_id},
                created_at=created_at,
            )
        )
    detail = allowance_detail(current, wanted)
    if detail is not None:
        # 追加・削除がどちらもなければ記録しない
        record_audit(db, actor, kind.audit_action, project_id=project_id, detail=detail)
    commit_or_raise(db, kind.primary_key, kind.concurrent_error)
