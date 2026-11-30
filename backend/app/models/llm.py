"""プロジェクトで許可する LLM のテーブル（project_llm_models。31_data_llm_chat.md）。"""

from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

# モデル名の最大の長さ
LLM_MODEL_NAME_MAX_LENGTH = 200


class ProjectLlmModel(Base):
    """プロジェクトで許可する LLM。Ollama のモデル名で許可する。

    許可を外すときは行を削除する（そのモデルで作った会話・メッセージは残る）。
    """

    __tablename__ = "project_llm_models"

    project_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("projects.id"), primary_key=True)
    model_name: Mapped[str] = mapped_column(String(LLM_MODEL_NAME_MAX_LENGTH), primary_key=True)
    # 許可した日時
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
