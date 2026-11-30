"""利用量の API（/api/admin/usage・/api/auth/me/usage）の問い合わせ・レスポンスの型。

24_api_usage_audit.md の「2.」「6.」。

型の名前は、frontend の型（types.gen.ts）の名前になる。
"""

from typing import Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from app.schemas.query import QueryId, validate_period


class UsagePeriodQuery(BaseModel):
    """利用量の期間（クエリ文字列）。/api/auth/me/usage はこれだけを受け取る。"""

    # 期間の始まり（この日時を含む）。タイムゾーンつき。Python の予約語のため、名前を変えて受け取る
    from_: AwareDatetime = Field(alias="from")
    # 期間の終わり（この日時を含まない）。タイムゾーンつき
    to: AwareDatetime

    @model_validator(mode="after")
    def _check_period(self) -> Self:
        validate_period(self.from_, self.to)
        return self


class AdminUsageQuery(UsagePeriodQuery):
    """管理者の利用量の問い合わせの項目（期間と、プロジェクト・ユーザーの絞り込み）。"""

    # プロジェクトで絞り込む（省略したらすべて）
    project_id: QueryId | None = None
    # ユーザーで絞り込む（省略したらすべて）
    user_id: QueryId | None = None


class UsageRow(BaseModel):
    """利用量の1行（「プロジェクト × ユーザー」）。数え方は 24_api_usage_audit.md の「2.」。"""

    model_config = ConfigDict(from_attributes=True)

    project_id: int
    # プロジェクトの今の名前
    project_name: str
    user_id: int
    # ユーザーの今のログイン ID・表示名
    login_id: str
    display_name: str
    # チャットの会話の、ユーザーのメッセージの数（停止・エラーになった送信も数える）
    chat_messages: int
    # RAG の会話の、ユーザーのメッセージの数
    rag_messages: int
    # チャット・RAG の応答のトークン数の合計（Ollama の prompt_eval_count。空は 0）
    prompt_tokens: int
    # 同（Ollama の eval_count。空は 0）
    completion_tokens: int
    # 完了した画像の生成の数
    image_generations: int
    # 完了した生成の画像の枚数
    images: int


class UsageTotal(BaseModel):
    """利用量の合計（rows の数をすべて足したもの）。"""

    model_config = ConfigDict(from_attributes=True)

    chat_messages: int
    rag_messages: int
    prompt_tokens: int
    completion_tokens: int
    image_generations: int
    images: int


class UsageReport(BaseModel):
    """利用量（GET /api/admin/usage・GET /api/auth/me/usage のレスポンス）。"""

    # app/services/usage.py の UsageSummary から作る
    model_config = ConfigDict(from_attributes=True)

    # プロジェクトの名前の順、同じプロジェクトの中はログイン ID の順
    rows: list[UsageRow]
    # rows の合計（行がなければすべて 0）
    total: UsageTotal
