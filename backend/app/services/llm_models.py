"""プロジェクトで許可する LLM（project_llm_models）の取得と設定。"""

from collections.abc import Sequence
from collections.abc import Set as AbstractSet

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.models import Project, ProjectLlmModel
from app.services.audit import Actor, allowance_detail, record_audit
from app.services.auth import now


def list_project_llm_models(db: Session, project_id: int) -> Sequence[ProjectLlmModel]:
    """プロジェクトで許可している LLM を、名前の順に返す。"""
    return db.scalars(
        select(ProjectLlmModel)
        .where(ProjectLlmModel.project_id == project_id)
        .order_by(ProjectLlmModel.model_name)
    ).all()


def project_llm_model_names(db: Session, project_id: int) -> list[str]:
    """プロジェクトで許可している LLM の名前を、名前の順に返す。"""
    return [row.model_name for row in list_project_llm_models(db, project_id)]


def count_projects_by_model(db: Session) -> dict[str, int]:
    """モデル名ごとに、許可しているプロジェクトの数（アーカイブしたものも含む）を返す。"""
    rows = db.execute(
        select(ProjectLlmModel.model_name, func.count()).group_by(ProjectLlmModel.model_name)
    ).all()
    return {name: count for name, count in rows}


def replace_project_llm_models(
    db: Session,
    actor: Actor,
    project_id: int,
    names: Sequence[str],
    verified: AbstractSet[str],
) -> Sequence[ProjectLlmModel]:
    """プロジェクトで許可する LLM を、names でまとめて置き換える。

    今も許可しているモデルは、許可した日時をそのまま残す。
    Ollama にあるかの確認は、呼び出し側で先に行い、確かめた名前を verified に渡す。
    ロックを取ったあとに読み直した許可から見て、新しく追加するモデルが verified にないときは
    ConcurrentChangeError（呼び出し側が確かめたあとに、ほかの設定で許可が外された場合）。
    追加・削除があれば、操作ログ（admin.project_llm_models.update）を記録する。
    """
    # 同時に来た設定のリクエストが、同じ行を追加して主キーの違反にならないよう、
    # プロジェクトの行をロックしてから置き換える。外部キーの確認（メンバーの追加など）とは
    # ぶつからないよう、FOR NO KEY UPDATE にする
    db.execute(select(Project.id).where(Project.id == project_id).with_for_update(key_share=True))
    wanted = set(names)
    current = set(project_llm_model_names(db, project_id))
    added = wanted - current
    if not added <= verified:
        db.rollback()
        raise ConcurrentChangeError
    removed = current - wanted
    if removed:
        db.execute(
            delete(ProjectLlmModel).where(
                ProjectLlmModel.project_id == project_id,
                ProjectLlmModel.model_name.in_(removed),
            )
        )
    created_at = now()
    for name in sorted(added):
        db.add(ProjectLlmModel(project_id=project_id, model_name=name, created_at=created_at))
    detail = allowance_detail(current, wanted)
    if detail is not None:
        # 追加・削除がどちらもなければ記録しない
        record_audit(
            db, actor, "admin.project_llm_models.update", project_id=project_id, detail=detail
        )
    db.commit()
    return list_project_llm_models(db, project_id)


class ConcurrentChangeError(Exception):
    """同時に来たほかの設定と重なり、Ollama で確かめていないモデルを新しく許可することになった。"""


def record_llm_import(db: Session, actor: Actor, name: str, file_name: str, size: int) -> None:
    """LLM のファイルからの取り込みを、操作ログに記録する（21_api_llm_chat.md の「9.」）。"""
    record_audit(
        db,
        actor,
        "admin.llm_model.import",
        detail={"name": name, "file_name": file_name, "size": size},
    )
    db.commit()


def record_llm_delete(db: Session, actor: Actor, name: str, project_count: int) -> None:
    """LLM の削除を、操作ログに記録する。

    project_count は、削除したときに許可していたプロジェクトの数。
    """
    record_audit(
        db,
        actor,
        "admin.llm_model.delete",
        detail={"name": name, "project_count": project_count},
    )
    db.commit()
