"""認証の API のリクエスト・レスポンスの型。"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.project import ProjectFeatures

# ユーザーの入力の規則（20_api_auth_user_project.md の「2. 認証」「4. ユーザーの管理」）
LOGIN_ID_PATTERN = r"^[a-z0-9._-]{3,32}$"
DISPLAY_NAME_MAX_LENGTH = 50
PASSWORD_MIN_LENGTH = 8
PASSWORD_MAX_LENGTH = 128


class LoginRequest(BaseModel):
    """ログインのリクエスト。

    形式の誤りで 422 を返すと、ログイン ID の規則が漏れたり、失敗の理由が分かれたりするため、
    ここでは形式を確かめない（合わなければ、照合に失敗して 401 になる）。
    """

    login_id: str
    password: str


class PasswordChangeRequest(BaseModel):
    """自分のパスワードの変更のリクエスト。"""

    current_password: str
    new_password: str = Field(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)


class MeUser(BaseModel):
    """自分の情報（ユーザー）。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    login_id: str
    display_name: str
    role: Literal["admin", "user"]


class MeProject(BaseModel):
    """自分が参加しているプロジェクト。"""

    id: int
    name: str
    features: ProjectFeatures


class MeResponse(BaseModel):
    """自分の情報（GET /api/auth/me、POST /api/auth/login のレスポンス）。"""

    user: MeUser
    projects: list[MeProject]
