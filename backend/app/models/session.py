"""ログインのセッションのテーブル（sessions）。

DB のセッション（SQLAlchemy の Session）と区別するため、クラス名は UserSession にする。
"""

from datetime import datetime

from sqlalchemy import CHAR, BigInteger, DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class UserSession(Base):
    """ログインのセッション。ログアウト・無効化・パスワードの変更・期限切れで行を削除する。"""

    __tablename__ = "sessions"

    # セッションの ID の SHA-256（16進数）。ID そのものは保存しない
    id: Mapped[str] = mapped_column(CHAR(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
