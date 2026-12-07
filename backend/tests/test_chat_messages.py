"""メッセージの送信（POST .../conversations/{conversation_id}/messages）のテスト。

Ollama は偽物（tests/fake_ollama.py）に差し替える。通信が切れたときと、作成中の 409 は、
TestClient では途中で切れないため、ASGI のアプリを直接呼んで確かめる。
"""

import json
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import anyio
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.conversation_stream import replying_conversations
from app.db.session import SessionLocal, engine
from app.models import Conversation, Project, User
from app.services import conversations as conversations_service
from app.services.ollama import OllamaChatError, OllamaChatMessage, OllamaUnavailableError
from tests.conftest import (
    CONVERSATION_NOT_FOUND,
    TEST_LLM_MODEL,
    LlmModelAllower,
    MemberFactory,
    ProjectFactory,
    add_message,
    make_conversation,
    parse_datetime,
    saved_messages,
)
from tests.fake_ollama import FakeOllamaClient
from tests.streaming import AsgiCall, parse_lines

MODEL = TEST_LLM_MODEL


@pytest.fixture
def project(
    create_project: ProjectFactory,
    add_member: MemberFactory,
    allow_llm_model: LlmModelAllower,
    member: User,
) -> Project:
    """チャットが有効で、member が参加し、MODEL を許可したプロジェクト。"""
    project = create_project()
    add_member(project, member)
    allow_llm_model(project, MODEL)
    return project


@pytest.fixture
def conversation(db: Session, project: Project, member: User) -> Conversation:
    return make_conversation(db, project, member, created_at=datetime(2026, 11, 1, tzinfo=UTC))


def messages_url(conversation: Conversation) -> str:
    return f"/api/projects/{conversation.project_id}/conversations/{conversation.id}/messages"


def send(client: TestClient, conversation: Conversation, content: str = "Docker とは") -> Any:
    return client.post(messages_url(conversation), json={"content": content, "model": MODEL})


# ---- 送信とストリーミング ----


def test_send_message(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """start → delta… → done の順に返し、ユーザーのメッセージと応答を保存する。"""
    response = send(client, conversation, "Docker の使い方を\n教えて")

    assert response.status_code == 200
    assert response.headers["content-type"] == "application/x-ndjson"
    lines = parse_lines(response.text)
    assert [line["type"] for line in lines] == ["start", "delta", "delta", "delta", "done"]

    user_row, assistant_row = saved_messages(db, conversation)
    start = lines[0]
    assert start["conversation"]["id"] == conversation.id
    assert start["conversation"]["title"] == "Docker の使い方を 教えて"
    assert start["user_message"] == {
        "id": user_row.id,
        "role": "user",
        "content": "Docker の使い方を\n教えて",
        "model": MODEL,
        "status": "completed",
        "created_at": start["user_message"]["created_at"],
    }
    assert [line["content"] for line in lines[1:4]] == ["こんにちは", "。", "Docker は…"]
    done = lines[-1]["assistant_message"]
    assert done["id"] == assistant_row.id
    assert done["role"] == "assistant"
    assert done["content"] == "こんにちは。Docker は…"
    assert done["model"] == MODEL
    assert done["status"] == "completed"

    assert user_row.role == "user"
    assert user_row.content == "Docker の使い方を\n教えて"
    assert assistant_row.content == "こんにちは。Docker は…"
    assert assistant_row.status == "completed"
    # トークン数は、Ollama の最後の行の数を応答に入れる。ユーザーのメッセージは空
    assert (assistant_row.prompt_tokens, assistant_row.completion_tokens) == (26, 120)
    assert (user_row.prompt_tokens, user_row.completion_tokens) == (None, None)
    # 会話の updated_at は、応答を保存したときの日時
    db.refresh(conversation)
    assert conversation.title == "Docker の使い方を 教えて"
    assert conversation.updated_at == assistant_row.created_at
    assert parse_datetime(start["conversation"]["updated_at"]) == user_row.created_at
    # 作り終わったら、作成中の登録を外す
    assert conversation.id not in replying_conversations


def test_send_message_skips_empty_delta(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """空の文字列は delta で送らない。"""
    fake_ollama.chat_chunks = ["", "はい", ""]

    lines = parse_lines(send(client, conversation).text)

    assert [line["type"] for line in lines] == ["start", "delta", "done"]
    assert lines[1]["content"] == "はい"


def test_send_message_without_token_counts(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """Ollama の最後の行に数がなければ、完了した応答でもトークン数は空。"""
    fake_ollama.chat_prompt_tokens = None
    fake_ollama.chat_completion_tokens = None

    send(client, conversation)

    _, assistant_row = saved_messages(db, conversation)
    assert assistant_row.status == "completed"
    assert (assistant_row.prompt_tokens, assistant_row.completion_tokens) == (None, None)


def test_title_is_set_only_once(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """タイトルは最初のメッセージで付け、2回目以降は変えない。"""
    send(client, conversation, "最初の質問")
    lines = parse_lines(send(client, conversation, "次の質問").text)

    assert lines[0]["conversation"]["title"] == "最初の質問"


def test_title_is_kept_when_renamed(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """送る前にタイトルを変えていたら、そのタイトルを残す。"""
    conversation.title = "自分で付けた名前"
    db.commit()

    lines = parse_lines(send(client, conversation, "最初の質問").text)

    assert lines[0]["conversation"]["title"] == "自分で付けた名前"


def test_send_message_history(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """Ollama には、この会話のメッセージを古い順に送る（error の応答は除く）。"""
    add_message(db, conversation, "user", "質問1")
    add_message(db, conversation, "assistant", "答え1")
    add_message(db, conversation, "user", "質問2")
    add_message(db, conversation, "assistant", "失敗", status="error")
    add_message(db, conversation, "user", "質問3")
    add_message(db, conversation, "assistant", "途中", status="interrupted")

    send(client, conversation, "質問4")

    (call,) = fake_ollama.chat_calls
    assert call.model == MODEL
    assert call.messages == [
        OllamaChatMessage(role="user", content="質問1"),
        OllamaChatMessage(role="assistant", content="答え1"),
        OllamaChatMessage(role="user", content="質問2"),
        OllamaChatMessage(role="user", content="質問3"),
        OllamaChatMessage(role="assistant", content="途中"),
        OllamaChatMessage(role="user", content="質問4"),
    ]


def test_conversation_order_after_send(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    project: Project,
    member: User,
    conversation: Conversation,
) -> None:
    """送信すると会話の updated_at が新しくなり、一覧の先頭に来る。"""
    newer = Conversation(
        project_id=project.id,
        user_id=member.id,
        created_at=datetime(2026, 11, 2, tzinfo=UTC),
        updated_at=datetime(2026, 11, 2, tzinfo=UTC),
    )
    db.add(newer)
    db.commit()

    send(client, conversation)

    ids = [item["id"] for item in client.get(f"/api/projects/{project.id}/conversations").json()]
    assert ids == [conversation.id, newer.id]


# ---- 確認（422・400） ----


@pytest.mark.parametrize(
    "content",
    ["", "   \n\t　", "a\x00b", "a" * 10001],
    ids=["empty", "blank", "nul", "too-long"],
)
def test_send_message_invalid_content(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
    content: str,
) -> None:
    """content は 1〜10000 文字。空白だけ・NUL 文字は 422。"""
    response = send(client, conversation, content)

    assert response.status_code == 422
    assert saved_messages(db, conversation) == []
    assert fake_ollama.chat_calls == []


def test_send_message_max_length(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    conversation: Conversation,
) -> None:
    """content は 10000 文字まで送れる。"""
    response = send(client, conversation, "a" * 10000)

    assert response.status_code == 200


@pytest.mark.parametrize("model", ["gemma3:270m", ""])
def test_send_message_model_not_allowed(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
    model: str,
) -> None:
    """プロジェクトで許可していないモデルは 400。メッセージは保存しない。"""
    response = client.post(messages_url(conversation), json={"content": "質問", "model": model})

    assert response.status_code == 400
    assert response.json() == {"detail": "このモデルはこのプロジェクトでは使えません"}
    assert saved_messages(db, conversation) == []
    assert fake_ollama.chat_calls == []


def test_send_message_model_allowed_in_other_project(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    create_project: ProjectFactory,
    allow_llm_model: LlmModelAllower,
    conversation: Conversation,
) -> None:
    """ほかのプロジェクトで許可しているモデルも 400。"""
    other = create_project(name="ほか")
    allow_llm_model(other, "gemma3:270m")

    response = client.post(
        messages_url(conversation), json={"content": "質問", "model": "gemma3:270m"}
    )

    assert response.status_code == 400


# ---- Ollama のエラー ----


@pytest.mark.parametrize(
    ("setup", "detail", "content"),
    [
        (
            lambda fake: setattr(fake, "unavailable", True),
            "Ollama に接続できません",
            "",
        ),
        (
            lambda fake: setattr(fake, "model_not_found", True),
            "モデル「qwen2.5:0.5b」が Ollama にありません",
            "",
        ),
        (
            lambda fake: setattr(fake, "chat_error", OllamaChatError()),
            "応答を作れませんでした",
            "こんにちは。Docker は…",
        ),
        (
            lambda fake: setattr(fake, "chat_error", OllamaUnavailableError()),
            "Ollama に接続できません",
            "こんにちは。Docker は…",
        ),
        (
            lambda fake: setattr(fake, "chat_error", RuntimeError("想定しないエラー")),
            "応答を作れませんでした",
            "こんにちは。Docker は…",
        ),
    ],
    ids=["unavailable", "model-not-found", "chat-error", "timeout-midway", "unexpected"],
)
def test_send_message_ollama_error(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
    setup: Callable[[FakeOllamaClient], None],
    detail: str,
    content: str,
) -> None:
    """Ollama のエラーは、done の代わりに error の行。それまでの応答を error で保存する。"""
    setup(fake_ollama)

    response = send(client, conversation)

    assert response.status_code == 200
    lines = parse_lines(response.text)
    assert lines[0]["type"] == "start"
    error = lines[-1]
    assert error["type"] == "error"
    assert error["detail"] == detail
    assert [line["type"] for line in lines[1:-1]] == ["delta"] * (3 if content else 0)
    user_row, assistant_row = saved_messages(db, conversation)
    assert error["assistant_message"]["id"] == assistant_row.id
    assert error["assistant_message"]["status"] == "error"
    assert error["assistant_message"]["content"] == content
    assert assistant_row.status == "error"
    assert assistant_row.content == content
    # エラーの応答のトークン数は空
    assert (assistant_row.prompt_tokens, assistant_row.completion_tokens) == (None, None)
    assert conversation.id not in replying_conversations


def test_error_reply_is_not_sent_to_ollama(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    conversation: Conversation,
) -> None:
    """エラーで終わった応答は、次の送信で Ollama に送らない。"""
    fake_ollama.unavailable = True
    send(client, conversation, "質問1")
    fake_ollama.unavailable = False

    send(client, conversation, "質問2")

    assert fake_ollama.chat_calls[-1].messages == [
        OllamaChatMessage(role="user", content="質問1"),
        OllamaChatMessage(role="user", content="質問2"),
    ]


# ---- 通信が切れたとき・作成中の 409（ASGI のアプリを直接呼ぶ） ----


@pytest.mark.anyio
async def test_disconnect_saves_interrupted(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """画面が通信を切ったら、Ollama への要求も止め、それまでの応答を interrupted で保存する。"""
    fake_ollama.chat_chunks = ["途中まで"]
    # 応答の続きが届かない（Ollama が考えている）間に、通信を切る
    fake_ollama.chat_wait = anyio.Event()
    call = AsgiCall(messages_url(conversation), {"content": "質問", "model": MODEL}, session_token)

    with anyio.fail_after(10):
        async with anyio.create_task_group() as tg:
            tg.start_soon(call.run)
            await call.first_delta.wait()
            # 応答を待つ間、DB の接続を持ち続けない（08_backend_additions.md の「2.」）
            assert engine.pool.checkedout() == 0  # type: ignore[attr-defined]
            call.disconnect.set()

    assert call.status == 200
    assert [line["type"] for line in call.lines()] == ["start", "delta"]
    assert fake_ollama.chat_closed
    user_row, assistant_row = saved_messages(db, conversation)
    assert user_row.content == "質問"
    assert assistant_row.role == "assistant"
    assert assistant_row.status == "interrupted"
    assert assistant_row.content == "途中まで"
    # 停止した応答のトークン数は空
    assert (assistant_row.prompt_tokens, assistant_row.completion_tokens) == (None, None)
    assert conversation.id not in replying_conversations


@pytest.mark.anyio
async def test_disconnect_before_any_delta(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """応答の文字が届く前に通信が切れても、空の応答を interrupted で保存する。"""
    fake_ollama.chat_chunks = []
    fake_ollama.chat_wait = anyio.Event()
    call = AsgiCall(messages_url(conversation), {"content": "質問", "model": MODEL}, session_token)

    with anyio.fail_after(10):
        async with anyio.create_task_group() as tg:
            tg.start_soon(call.run)
            # Ollama の呼び出しが始まるまで待ってから切る
            while not fake_ollama.chat_calls:
                await anyio.sleep(0.01)
            call.disconnect.set()

    assert fake_ollama.chat_closed
    _, assistant_row = saved_messages(db, conversation)
    assert assistant_row.status == "interrupted"
    assert assistant_row.content == ""
    assert conversation.id not in replying_conversations


@pytest.mark.anyio
async def test_send_while_replying_is_409(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """同じ会話で応答を作成中なら 409。終わったら、また送れる。"""
    fake_ollama.chat_wait = anyio.Event()
    body = {"content": "質問", "model": MODEL}
    first = AsgiCall(messages_url(conversation), body, session_token)
    second = AsgiCall(messages_url(conversation), {**body, "content": "次"}, session_token)

    with anyio.fail_after(10):
        async with anyio.create_task_group() as tg:
            tg.start_soon(first.run)
            await first.first_delta.wait()
            # 2回目は、確認で 409 になり、すぐに終わる
            await second.run()
            fake_ollama.chat_wait.set()

    assert second.status == 409
    assert json.loads(b"".join(second.chunks)) == {
        "detail": "応答を作成中です。終わってから送ってください"
    }
    assert first.status == 200
    assert first.lines()[-1]["type"] == "done"
    # 2回目のメッセージは保存しない
    assert [row.content for row in saved_messages(db, conversation)] == [
        "質問",
        "こんにちは。Docker は…",
    ]
    assert conversation.id not in replying_conversations

    # 作り終わったら、また送れる
    third = AsgiCall(messages_url(conversation), {**body, "content": "3回目"}, session_token)
    with anyio.fail_after(10):
        await third.run()
    assert third.status == 200


@pytest.mark.anyio
async def test_other_conversation_is_not_blocked(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    project: Project,
    member: User,
    conversation: Conversation,
) -> None:
    """ほかの会話は、応答を作成中でも送れる（409 は同じ会話だけ）。"""
    other = Conversation(
        project_id=project.id,
        user_id=member.id,
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )
    db.add(other)
    db.commit()
    fake_ollama.chat_wait = anyio.Event()
    body = {"content": "質問", "model": MODEL}
    first = AsgiCall(messages_url(conversation), body, session_token)
    second = AsgiCall(messages_url(other), body, session_token)

    with anyio.fail_after(10):
        async with anyio.create_task_group() as tg:
            tg.start_soon(first.run)
            await first.first_delta.wait()
            tg.start_soon(second.run)
            await second.first_delta.wait()
            fake_ollama.chat_wait.set()

    assert first.status == 200
    assert second.status == 200


@pytest.mark.anyio
async def test_cancelled_request_saves_interrupted(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """リクエストの処理そのものが取り消されても（サーバーの停止など）、応答の保存を終える。"""
    fake_ollama.chat_chunks = ["途中まで"]
    fake_ollama.chat_wait = anyio.Event()
    call = AsgiCall(messages_url(conversation), {"content": "質問", "model": MODEL}, session_token)

    with anyio.fail_after(10):
        async with anyio.create_task_group() as tg:
            tg.start_soon(call.run)
            await call.first_delta.wait()
            tg.cancel_scope.cancel()

    assert fake_ollama.chat_closed
    _, assistant_row = saved_messages(db, conversation)
    assert assistant_row.status == "interrupted"
    assert assistant_row.content == "途中まで"
    # 停止した応答のトークン数は空
    assert (assistant_row.prompt_tokens, assistant_row.completion_tokens) == (None, None)
    assert conversation.id not in replying_conversations


# ---- 削除との重なり（21_api_llm_chat.md の「8.」） ----


def test_conversation_deleted_after_check_is_404(
    client: TestClient,
    fake_ollama: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """確認のあと、ユーザーのメッセージを保存する前に会話が削除されていたら 404。何も保存しない。"""
    original = conversations_service.add_user_message

    def delete_then_add(session: Session, *args: Any, **kwargs: Any) -> Any:
        # 別のリクエストが、ちょうどこのときに会話を削除した
        with SessionLocal() as other:
            row = other.get(Conversation, conversation.id)
            assert row is not None
            row.deleted_at = datetime.now(UTC)
            other.commit()
        return original(session, *args, **kwargs)

    monkeypatch.setattr(conversations_service, "add_user_message", delete_then_add)

    response = send(client, conversation)

    assert response.status_code == 404
    assert response.json() == CONVERSATION_NOT_FOUND
    assert saved_messages(db, conversation) == []
    assert conversation.id not in replying_conversations
    # Ollama は呼ばない
    assert fake_ollama.chat_calls == []


def test_reply_is_saved_even_if_conversation_deleted(
    db: Session, conversation: Conversation
) -> None:
    """応答の作成中に会話が削除されても、応答は保存し、会話の updated_at も更新する。"""
    conversation.deleted_at = datetime.now(UTC)
    db.commit()

    message = conversations_service.add_assistant_message(
        db, conversation.id, "途中まで", MODEL, "interrupted"
    )

    rows = saved_messages(db, conversation)
    assert [(row.id, row.content, row.status) for row in rows] == [
        (message.id, "途中まで", "interrupted")
    ]
    db.refresh(conversation)
    assert conversation.updated_at == message.created_at
