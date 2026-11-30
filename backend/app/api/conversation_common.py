"""チャットの会話と RAG の会話の API で、共通に使うもの（22_api_rag.md の「6.」）。

RAG の会話の API は、チャットの会話の API と同じ作り・決まりで、違うところだけを
app/api/routes/rag_conversations.py に書く。
"""

from fastapi import HTTPException, status

from app.api.errors import CONVERSATION_NOT_FOUND_DETAIL, LLM_MODEL_NOT_ALLOWED_DETAIL

# 会話の ID があるパスで、会話がないとき
CONVERSATION_RESPONSES: dict[int | str, dict[str, str]] = {
    404: {"description": "プロジェクトまたは会話がない（ほかのユーザーの会話・削除した会話も）"}
}

# 送信の API の、OpenAPI の 200 の説明
SEND_MESSAGE_RESPONSE_DESCRIPTION = (
    "応答のストリーミング（NDJSON。1行に1つの JSON）。start → delta… → done または error の順"
)
# RAG の送信の API の、OpenAPI の 200 の説明
RAG_SEND_MESSAGE_RESPONSE_DESCRIPTION = (
    "応答のストリーミング（NDJSON。1行に1つの JSON）。"
    "start → sources → delta… → done または error の順（埋め込みに失敗したら sources はない）"
)


def conversation_not_found() -> HTTPException:
    """会話がないときの 404。"""
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail=CONVERSATION_NOT_FOUND_DETAIL
    )


def check_llm_model_allowed(model: str, allowed: list[str]) -> None:
    """プロジェクトで許可している LLM でなければ 400。"""
    if model not in allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=LLM_MODEL_NOT_ALLOWED_DETAIL
        )
