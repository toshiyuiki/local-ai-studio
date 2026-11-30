"""パスワードのハッシュ化・照合と、セッションの ID の生成・ハッシュ値。"""

import hashlib
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

# Argon2id。既定の設定（RFC 9106 の低メモリ向けの設定）を使う
_password_hasher = PasswordHasher()

# セッションの ID の長さ（バイト）
SESSION_TOKEN_BYTES = 32


def hash_password(password: str) -> str:
    """パスワードを Argon2id でハッシュ化する。"""
    return _password_hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    """パスワードがハッシュ値と一致するかを返す。"""
    try:
        return _password_hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


# 照合の時間を揃えるためのダミーのハッシュ値。最初の照合だけ遅くならないよう、読み込み時に作る
_DUMMY_PASSWORD_HASH = _password_hasher.hash(secrets.token_urlsafe(16))


def verify_dummy_password(password: str) -> None:
    """ログイン ID が存在しないときに、パスワードの照合と同じ程度の時間をかける。"""
    verify_password(_DUMMY_PASSWORD_HASH, password)


def generate_session_token() -> str:
    """セッションの ID（Cookie に入れるランダムな文字列）を作る。"""
    return secrets.token_urlsafe(SESSION_TOKEN_BYTES)


def hash_session_token(token: str) -> str:
    """セッションの ID の SHA-256（16進数、64文字）を返す。DB にはこの値だけを保存する。"""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
