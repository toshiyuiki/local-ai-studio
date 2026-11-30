"""commit_or_raise・flush_or_raise（一意制約の違反の扱い）のテスト。

DB は使わず、Session を差し替えて確かめる。
"""

from unittest.mock import MagicMock

import pytest
from sqlalchemy.exc import IntegrityError

from app.db.commit import commit_or_raise, flush_or_raise


class NameTakenError(Exception):
    """テスト用の独自の例外。"""


def _integrity_error(message: str) -> IntegrityError:
    """制約の名前を含むメッセージの IntegrityError を作る。"""
    return IntegrityError("INSERT ...", {}, Exception(message))


def test_違反がなければコミットだけする() -> None:
    db = MagicMock()

    commit_or_raise(db, "uq_projects_name", NameTakenError)

    db.commit.assert_called_once()
    db.rollback.assert_not_called()


def test_指定した制約の違反はロールバックして指定の例外にする() -> None:
    db = MagicMock()
    db.commit.side_effect = _integrity_error(
        'duplicate key value violates unique constraint "uq_projects_name"'
    )

    with pytest.raises(NameTakenError) as exc_info:
        commit_or_raise(db, "uq_projects_name", NameTakenError)

    db.rollback.assert_called_once()
    # 元の IntegrityError は連鎖させない（from None）
    assert exc_info.value.__cause__ is None
    assert exc_info.value.__suppress_context__ is True


def test_ほかの制約の違反はロールバックしてそのまま投げ直す() -> None:
    db = MagicMock()
    error = _integrity_error('violates foreign key constraint "fk_project_members_user_id_users"')
    db.commit.side_effect = error

    with pytest.raises(IntegrityError) as exc_info:
        commit_or_raise(db, "uq_projects_name", NameTakenError)

    assert exc_info.value is error
    db.rollback.assert_called_once()


def test_フラッシュで違反がなければフラッシュだけする() -> None:
    db = MagicMock()

    flush_or_raise(db, "uq_projects_name", NameTakenError)

    db.flush.assert_called_once()
    db.commit.assert_not_called()
    db.rollback.assert_not_called()


def test_フラッシュで指定した制約の違反はロールバックして指定の例外にする() -> None:
    db = MagicMock()
    db.flush.side_effect = _integrity_error(
        'duplicate key value violates unique constraint "uq_projects_name"'
    )

    with pytest.raises(NameTakenError) as exc_info:
        flush_or_raise(db, "uq_projects_name", NameTakenError)

    db.rollback.assert_called_once()
    db.commit.assert_not_called()
    assert exc_info.value.__cause__ is None
    assert exc_info.value.__suppress_context__ is True


def test_フラッシュでほかの制約の違反はロールバックしてそのまま投げ直す() -> None:
    db = MagicMock()
    error = _integrity_error('violates foreign key constraint "fk_project_members_user_id_users"')
    db.flush.side_effect = error

    with pytest.raises(IntegrityError) as exc_info:
        flush_or_raise(db, "uq_projects_name", NameTakenError)

    assert exc_info.value is error
    db.rollback.assert_called_once()
    db.commit.assert_not_called()
