"""ログイン、ログアウト、セッションの確認、パスワードの変更。"""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.security import (
    generate_session_token,
    hash_password,
    hash_session_token,
    verify_dummy_password,
    verify_password,
)
from app.models import User, UserSession
from app.services.audit import record_audit, record_login_failure

# セッションの有効期限（ログインから）
SESSION_LIFETIME = timedelta(days=7)


def now() -> datetime:
    """現在の日時（タイムゾーン付き）。"""
    return datetime.now(UTC)


@dataclass(frozen=True)
class AuthResult:
    """ログイン ID とパスワードを確かめた結果。

    user はログイン ID に当たるユーザー（いなければ None）。failure は失敗の理由
    （操作ログの detail の reason。成功なら None）。
    """

    user: User | None
    failure: Literal["invalid_credentials", "inactive"] | None


def check_credentials(db: Session, login_id: str, password: str) -> AuthResult:
    """ログイン ID とパスワードを確かめる。

    ログイン ID がないときも、パスワードの照合と同じ程度の時間をかける。
    パスワードが合っていて、ユーザーが無効なときだけ、理由を inactive にする
    （パスワードが違えば、無効なユーザーでも invalid_credentials）。
    """
    if "\x00" in login_id:
        # PostgreSQL の文字列には NUL を入れられず、問い合わせるとエラー（500）になる。
        # 存在しないログイン ID と同じに扱う
        verify_dummy_password(password)
        return AuthResult(user=None, failure="invalid_credentials")
    user = db.scalars(select(User).where(User.login_id == login_id)).one_or_none()
    if user is None:
        verify_dummy_password(password)
        return AuthResult(user=None, failure="invalid_credentials")
    if not verify_password(user.password_hash, password):
        return AuthResult(user=user, failure="invalid_credentials")
    if not user.is_active:
        return AuthResult(user=user, failure="inactive")
    return AuthResult(user=user, failure=None)


def create_session(db: Session, user: User) -> str:
    """セッションを作り、Cookie に入れるセッションの ID を返す。

    DB には、セッションの ID のハッシュ値だけを保存する。
    """
    token = generate_session_token()
    created_at = now()
    db.add(
        UserSession(
            id=hash_session_token(token),
            user_id=user.id,
            created_at=created_at,
            expires_at=created_at + SESSION_LIFETIME,
        )
    )
    return token


def delete_session(db: Session, token: str) -> bool:
    """セッションの ID に対応するセッションを削除する（なければ何もしない）。

    消した行があれば True を返す。
    """
    result = db.execute(delete(UserSession).where(UserSession.id == hash_session_token(token)))
    return bool(result.rowcount)


def login(db: Session, login_id: str, password: str, old_token: str | None) -> tuple[User, str]:
    """ログインする。成功したら (ユーザー, 新しいセッションの ID) を返す。

    ログイン ID がない・パスワードが違う・ユーザーが無効なら、操作ログ（auth.login_failed）を
    記録してコミットしてから、LoginFailedError。

    リクエストに古いセッションの Cookie があれば、削除してから新しいセッションを作る
    （セッション固定攻撃の対策）。
    """
    result = check_credentials(db, login_id, password)
    if result.failure is not None or result.user is None:
        # ログインの失敗だけは、記録してからエラーを返す（24_api_usage_audit.md の「4.」）。
        # ログイン ID に当たるユーザーがいれば、user_id を入れる
        user_id = result.user.id if result.user is not None else None
        record_login_failure(db, user_id, login_id, result.failure or "invalid_credentials")
        db.commit()
        raise LoginFailedError
    user = result.user
    if old_token:
        delete_session(db, old_token)
    token = create_session(db, user)
    record_audit(db, user, "auth.login")
    db.commit()
    return user, token


def logout(db: Session, token: str | None) -> None:
    """ログアウトする。セッションがなくても何もしない。

    ログインしている（有効なセッションがある）ときだけ、操作ログ（auth.logout）を記録する。
    """
    if token:
        user = _session_user(db, token)
        deleted = delete_session(db, token)
        # 同時に来たログアウトが先にセッションを消していたら（消した行がなければ）記録しない
        if user is not None and deleted:
            record_audit(db, user, "auth.logout")
        db.commit()


def _valid_session_user(db: Session, user_session: UserSession | None) -> User | None:
    """セッションの行が有効なら、そのユーザーを返す。

    行がない・期限切れ・ユーザーがいない・ユーザーが無効なら None。
    """
    if user_session is None or user_session.expires_at <= now():
        return None
    user = db.get(User, user_session.user_id)
    if user is None or not user.is_active:
        return None
    return user


def _session_user(db: Session, token: str) -> User | None:
    """セッションの ID から、ログイン中のユーザーを返す（行は消さない）。

    セッションがない・期限切れ・ユーザーが無効なら None。
    """
    return _valid_session_user(db, db.get(UserSession, hash_session_token(token)))


def get_user_by_session(db: Session, token: str) -> User | None:
    """セッションの ID からログイン中のユーザーを返す。

    セッションがない、期限切れ、ユーザーが無効のときは None を返す。
    行はあるが無効なとき（期限切れ・ユーザーがいない・ユーザーが無効）は、セッションの行を削除する。
    """
    session_id = hash_session_token(token)
    user_session = db.get(UserSession, session_id)
    if user_session is None:
        return None
    user = _valid_session_user(db, user_session)
    if user is None:
        # 同時に来たリクエストが先に削除していても警告が出ないよう、DELETE 文で削除する
        db.execute(delete(UserSession).where(UserSession.id == session_id))
        db.commit()
    return user


def change_password(
    db: Session, user: User, current_token: str, current_password: str, new_password: str
) -> None:
    """自分のパスワードを変更する。今のパスワードが違えば CurrentPasswordMismatchError。

    変更したら、いま使っているセッション以外の、自分のセッションを削除する。
    """
    if not verify_password(user.password_hash, current_password):
        raise CurrentPasswordMismatchError
    user.password_hash = hash_password(new_password)
    user.updated_at = now()
    db.execute(
        delete(UserSession).where(
            UserSession.user_id == user.id,
            UserSession.id != hash_session_token(current_token),
        )
    )
    record_audit(db, user, "auth.password_change")
    db.commit()


class LoginFailedError(Exception):
    """ログインに失敗した（ログイン ID がない、パスワードが違う、ユーザーが無効）。"""


class CurrentPasswordMismatchError(Exception):
    """パスワードの変更で、今のパスワードが違う。"""
