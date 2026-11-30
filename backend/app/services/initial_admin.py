"""最初の管理者の作成（backend の起動時に呼ぶ）。"""

import logging
import re

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import User
from app.models.user import ROLE_ADMIN
from app.schemas.auth import LOGIN_ID_PATTERN, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH
from app.services.auth import now

logger = logging.getLogger(__name__)

# 最初の管理者の表示名
INITIAL_ADMIN_DISPLAY_NAME = "管理者"


def create_initial_admin(db: Session, login_id: str | None, password: str | None) -> User | None:
    """ユーザーが1人もいなければ、最初の管理者を作る。作ったユーザーを返す（作らなければ None）。

    - ユーザーが1人以上いれば、何もしない
    - 値が設定されていなければ、警告を出して作らない
    - ログイン ID・パスワードがユーザー作成の規則に合わなければ、エラーを出して作らない
    """
    if db.scalar(select(exists().where(User.id.is_not(None)))):
        return None

    if not login_id or not password:
        logger.warning(
            "ユーザーが1人もいませんが、INITIAL_ADMIN_LOGIN_ID と INITIAL_ADMIN_PASSWORD が"
            "設定されていないため、最初の管理者を作りません"
        )
        return None

    if not re.fullmatch(LOGIN_ID_PATTERN, login_id):
        logger.error(
            "INITIAL_ADMIN_LOGIN_ID が規則（英小文字・数字・「.」「_」「-」で3〜32文字）に"
            "合わないため、最初の管理者を作りません"
        )
        return None
    if not PASSWORD_MIN_LENGTH <= len(password) <= PASSWORD_MAX_LENGTH:
        logger.error(
            "INITIAL_ADMIN_PASSWORD が規則（%d〜%d文字）に合わないため、最初の管理者を作りません",
            PASSWORD_MIN_LENGTH,
            PASSWORD_MAX_LENGTH,
        )
        return None

    created_at = now()
    user = User(
        login_id=login_id,
        display_name=INITIAL_ADMIN_DISPLAY_NAME,
        password_hash=hash_password(password),
        role=ROLE_ADMIN,
        is_active=True,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(user)
    db.commit()
    logger.info("最初の管理者（ログイン ID：%s）を作りました", login_id)
    return user
