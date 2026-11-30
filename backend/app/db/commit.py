"""コミットと、一意制約の違反の扱い。"""

from collections.abc import Callable

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session


def _run_or_raise(
    db: Session, operation: Callable[[], None], constraint_name: str, error: type[Exception]
) -> None:
    """operation（コミット・フラッシュ）を行う。指定した制約に反したら、ロールバックして
    error を投げる。ほかの制約の違反は、ロールバックしてそのまま投げ直す。
    """
    try:
        operation()
    except IntegrityError as integrity_error:
        db.rollback()
        if constraint_name in str(integrity_error.orig):
            raise error from None
        raise


def commit_or_raise(db: Session, constraint_name: str, error: type[Exception]) -> None:
    """コミットする。指定した制約に反したら、ロールバックして error を投げる。

    事前の確認のあとに、同時に来たリクエストが同じ値を使ったときのため。
    ほかの制約の違反は、そのまま投げ直す。
    制約の名前は db/base.py の名前の付け方による。
    """
    _run_or_raise(db, db.commit, constraint_name, error)


def flush_or_raise(db: Session, constraint_name: str, error: type[Exception]) -> None:
    """フラッシュする（追加した行の ID を得るため）。指定した制約に反したら、ロールバックして
    error を投げる（commit_or_raise と同じ扱い）。

    作った行の ID を操作ログ（target_id）に入れてから、同じトランザクションで
    コミットするときに使う。
    """
    _run_or_raise(db, db.flush, constraint_name, error)
