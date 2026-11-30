"""RAG の会話の API（/api/projects/{project_id}/rag/conversations...）のテスト。

22_api_rag.md の「6.」「8.」。

Ollama は偽物（tests/fake_ollama.py）に差し替える。偽物の埋め込みは、文字列ごとに決めたベクトルを
返せるため、チャンクのベクトルと合わせて、検索の順番を確かめる。
"""

import math
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import anyio
import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.conversation_stream import replying_conversations
from app.models import (
    Conversation,
    Document,
    DocumentChunk,
    KnowledgeBase,
    Message,
    MessageSource,
    Project,
    ProjectKnowledgeBase,
    User,
)
from app.models.knowledge import EMBEDDING_DIMENSIONS
from app.services import conversations as conversations_service
from app.services.ollama import (
    OllamaChatError,
    OllamaChatMessage,
    OllamaEmbedError,
    OllamaUnavailableError,
)
from app.services.rag import FoundSource
from tests.conftest import (
    CONVERSATION_NOT_FOUND,
    JSON_HEADERS,
    PROJECT_NOT_FOUND,
    TEST_LLM_MODEL,
    LlmModelAllower,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    add_message,
    assign_knowledge_base,
    login_as,
    make_conversation,
    make_document,
    make_knowledge_base,
    parse_datetime,
    saved_messages,
)
from tests.fake_ollama import FakeOllamaClient
from tests.streaming import AsgiCall, parse_lines

MODEL = TEST_LLM_MODEL
EMBEDDING_MODEL = "granite-embedding:278m"
QUESTION = "経費精算の締め日は？"
SEND_BODY = {"content": QUESTION, "model": MODEL}
FEATURE_DISABLED = {"detail": "この機能はこのプロジェクトでは使えません"}
KNOWLEDGE_BASE_NOT_AVAILABLE = {"detail": "このナレッジはこのプロジェクトでは使えません"}

SYSTEM_PROMPT_HEAD = (
    "あなたは社内文書をもとに回答するアシスタントです。\n"
    "次の「参考文書」の内容だけを根拠に、日本語で回答してください。\n"
    "参考文書に答えが書かれていないときは「文書に記載がありません」と答えてください。\n"
    "\n"
    "参考文書：\n"
)


def vector(x: float, y: float) -> list[float]:
    """最初の2つの次元だけに値があるベクトル（コサイン距離を計算しやすくするため）。"""
    values = [0.0] * EMBEDDING_DIMENSIONS
    values[0] = x
    values[1] = y
    return values


# 質問のベクトル。x 軸の向き
QUESTION_VECTOR = vector(1, 0)


@pytest.fixture
def kb(db: Session) -> KnowledgeBase:
    return make_knowledge_base(db)


@pytest.fixture
def project(
    db: Session,
    create_project: ProjectFactory,
    add_member: MemberFactory,
    allow_llm_model: LlmModelAllower,
    member: User,
    kb: KnowledgeBase,
) -> Project:
    """RAG が有効（チャットは無効）なプロジェクト。

    member が参加し、MODEL を許可し、kb を割り当てる。
    """
    project = create_project(chat=False, rag=True)
    add_member(project, member)
    allow_llm_model(project, MODEL)
    assign_knowledge_base(db, project, kb)
    return project


@pytest.fixture
def conversation(db: Session, project: Project, member: User, kb: KnowledgeBase) -> Conversation:
    return make_conversation(
        db, project, member, created_at=datetime(2026, 11, 1, tzinfo=UTC), knowledge_base=kb
    )


@pytest.fixture
def fake(fake_ollama: FakeOllamaClient) -> FakeOllamaClient:
    """質問の埋め込みを QUESTION_VECTOR にした偽物の Ollama。"""
    fake_ollama.embeddings[QUESTION] = QUESTION_VECTOR
    fake_ollama.chat_chunks = ["締め日は", "25日です。"]
    return fake_ollama


def base_url(project: Project | int) -> str:
    project_id = project if isinstance(project, int) else project.id
    return f"/api/projects/{project_id}/rag/conversations"


def messages_url(conversation: Conversation) -> str:
    return f"{base_url(conversation.project_id)}/{conversation.id}/messages"


def send(client: TestClient, conversation: Conversation, content: str = QUESTION) -> Any:
    return client.post(messages_url(conversation), json={"content": content, "model": MODEL})


def add_chunk(
    db: Session, document: Document, chunk_index: int, content: str, embedding: list[float]
) -> DocumentChunk:
    chunk = DocumentChunk(
        document_id=document.id, chunk_index=chunk_index, content=content, embedding=embedding
    )
    db.add(chunk)
    db.commit()
    return chunk


def make_ready_document(
    db: Session, kb: KnowledgeBase, created_by: User, name: str, status: str = "ready"
) -> Document:
    return make_document(db, kb, created_by, name=name, content="本文", status=status)


def saved_sources(db: Session, message: Message) -> list[MessageSource]:
    db.expire_all()
    return list(
        db.scalars(
            select(MessageSource)
            .where(MessageSource.message_id == message.id)
            .order_by(MessageSource.rank)
        )
    )


# ---- 共通の確認 ----

# 会話の ID があるパス（method, path, body）
ID_PATHS: list[tuple[str, str, dict[str, Any] | None]] = [
    ("GET", "/{cid}", None),
    ("PATCH", "/{cid}", {"title": "新しい名前"}),
    ("DELETE", "/{cid}", None),
    ("POST", "/{cid}/messages", {"content": "質問", "model": MODEL}),
]
# すべてのパス
ALL_PATHS = [("GET", "", None), ("POST", "", {"knowledge_base_id": 1}), *ID_PATHS]


def call_api(
    client: TestClient,
    method: str,
    path: str,
    body: dict[str, Any] | None,
    project_id: int,
    conversation_id: int,
    prefix: str = "/rag/conversations",
) -> httpx2.Response:
    url = f"/api/projects/{project_id}{prefix}" + path.format(cid=conversation_id)
    return client.request(method, url, json=body, headers=JSON_HEADERS)


@pytest.mark.parametrize(("method", "path", "body"), ALL_PATHS)
class TestCommonChecks:
    """すべての RAG の会話の API で、共通の確認を同じ順で行う。"""

    def test_not_logged_in(
        self,
        client: TestClient,
        project: Project,
        conversation: Conversation,
        method: str,
        path: str,
        body: dict[str, Any] | None,
    ) -> None:
        """ログインしていなければ 401。"""
        response = call_api(client, method, path, body, project.id, conversation.id)

        assert response.status_code == 401

    def test_not_member(
        self,
        client: TestClient,
        db: Session,
        create_user: UserFactory,
        create_project: ProjectFactory,
        kb: KnowledgeBase,
        method: str,
        path: str,
        body: dict[str, Any] | None,
    ) -> None:
        """参加していないプロジェクトは 404（管理者も同じ）。"""
        admin = create_user(login_id="admin", role="admin")
        project = create_project(rag=True)
        conversation = make_conversation(db, project, admin, knowledge_base=kb)
        login_as(client, "admin")

        response = call_api(client, method, path, body, project.id, conversation.id)

        assert response.status_code == 404
        assert response.json() == PROJECT_NOT_FOUND

    def test_rag_disabled(
        self,
        client: TestClient,
        db: Session,
        session_token: str,
        project: Project,
        conversation: Conversation,
        method: str,
        path: str,
        body: dict[str, Any] | None,
    ) -> None:
        """RAG が無効なプロジェクトは 403（チャットが有効でも。過去の会話も見られない）。"""
        project.rag_enabled = False
        project.chat_enabled = True
        db.commit()

        response = call_api(client, method, path, body, project.id, conversation.id)

        assert response.status_code == 403
        assert response.json() == FEATURE_DISABLED


@pytest.mark.parametrize(("method", "path", "body"), ID_PATHS)
class TestConversationChecks:
    """会話の ID があるパスで、自分の RAG の会話でなければ 404。"""

    def test_chat_conversation_is_404(
        self,
        client: TestClient,
        db: Session,
        session_token: str,
        project: Project,
        member: User,
        method: str,
        path: str,
        body: dict[str, Any] | None,
    ) -> None:
        """チャットの会話の ID は 404。"""
        chat = make_conversation(db, project, member)

        response = call_api(client, method, path, body, project.id, chat.id)

        assert response.status_code == 404
        assert response.json() == CONVERSATION_NOT_FOUND

    def test_other_users_or_deleted_conversation_is_404(
        self,
        client: TestClient,
        db: Session,
        create_user: UserFactory,
        add_member: MemberFactory,
        session_token: str,
        project: Project,
        member: User,
        kb: KnowledgeBase,
        method: str,
        path: str,
        body: dict[str, Any] | None,
    ) -> None:
        """ほかのユーザーの会話・削除した会話は 404。"""
        other = create_user(login_id="sato")
        add_member(project, other)
        others = make_conversation(db, project, other, knowledge_base=kb)
        deleted = make_conversation(db, project, member, knowledge_base=kb, deleted=True)

        for conversation_id in (others.id, deleted.id):
            response = call_api(client, method, path, body, project.id, conversation_id)
            assert response.status_code == 404
            assert response.json() == CONVERSATION_NOT_FOUND

    def test_chat_api_rejects_rag_conversation(
        self,
        client: TestClient,
        db: Session,
        session_token: str,
        project: Project,
        conversation: Conversation,
        method: str,
        path: str,
        body: dict[str, Any] | None,
    ) -> None:
        """逆に、チャットの API は、RAG の会話の ID を 404 にする。"""
        project.chat_enabled = True
        db.commit()

        response = call_api(
            client, method, path, body, project.id, conversation.id, prefix="/conversations"
        )

        assert response.status_code == 404
        assert response.json() == CONVERSATION_NOT_FOUND


def test_chat_list_excludes_rag_conversations(
    client: TestClient,
    db: Session,
    session_token: str,
    project: Project,
    member: User,
    conversation: Conversation,
) -> None:
    """チャットの会話の一覧に RAG の会話を出さず、RAG の一覧にチャットの会話を出さない。"""
    project.chat_enabled = True
    db.commit()
    chat = make_conversation(db, project, member)

    chat_ids = [c["id"] for c in client.get(f"/api/projects/{project.id}/conversations").json()]
    rag_ids = [c["id"] for c in client.get(base_url(project)).json()]

    assert chat_ids == [chat.id]
    assert rag_ids == [conversation.id]


@pytest.mark.parametrize("conversation_id", [0, 2**63])
def test_conversation_id_out_of_range(
    client: TestClient, session_token: str, project: Project, conversation_id: int
) -> None:
    """会話の ID が 1〜bigint の最大値の外なら 422。"""
    response = client.get(f"{base_url(project)}/{conversation_id}")

    assert response.status_code == 422


# ---- 一覧・作成・取得・変更・削除 ----


def test_list_conversations(
    client: TestClient,
    db: Session,
    session_token: str,
    project: Project,
    member: User,
    kb: KnowledgeBase,
) -> None:
    """自分の RAG の会話を updated_at の新しい順に返す。ナレッジの名前は今の名前。"""
    other_kb = make_knowledge_base(db, name="製品マニュアル")
    base = datetime(2026, 11, 1, tzinfo=UTC)
    older = make_conversation(db, project, member, title="古い", created_at=base, knowledge_base=kb)
    newer = make_conversation(
        db,
        project,
        member,
        created_at=base,
        updated_at=base + timedelta(hours=1),
        knowledge_base=other_kb,
    )
    # 割り当てを外した・アーカイブしたナレッジの会話も、一覧に出す
    other_kb.name = "製品マニュアル（旧）"
    other_kb.is_archived = True
    db.commit()

    response = client.get(base_url(project))

    assert response.status_code == 200
    assert response.json() == [
        {
            "id": newer.id,
            "title": None,
            "knowledge_base": {"id": other_kb.id, "name": "製品マニュアル（旧）"},
            "created_at": response.json()[0]["created_at"],
            "updated_at": response.json()[0]["updated_at"],
        },
        {
            "id": older.id,
            "title": "古い",
            "knowledge_base": {"id": kb.id, "name": "社内規程"},
            "created_at": response.json()[1]["created_at"],
            "updated_at": response.json()[1]["updated_at"],
        },
    ]
    assert parse_datetime(response.json()[0]["updated_at"]) == base + timedelta(hours=1)


def test_create_conversation(
    client: TestClient, db: Session, session_token: str, project: Project, kb: KnowledgeBase
) -> None:
    """ナレッジを選んで会話を作る。201。"""
    response = client.post(base_url(project), json={"knowledge_base_id": kb.id})

    assert response.status_code == 201
    body = response.json()
    assert body["title"] is None
    assert body["knowledge_base"] == {"id": kb.id, "name": "社内規程"}
    row = db.get(Conversation, body["id"])
    assert row is not None
    assert row.kind == "rag"
    assert row.knowledge_base_id == kb.id
    assert parse_datetime(body["created_at"]) == row.created_at == row.updated_at


def test_create_conversation_unavailable_knowledge_base(
    client: TestClient, db: Session, session_token: str, project: Project, kb: KnowledgeBase
) -> None:
    """割り当てていない・アーカイブした・存在しないナレッジは 400。"""
    unassigned = make_knowledge_base(db, name="割り当てなし")
    archived = make_knowledge_base(db, name="アーカイブ済み", is_archived=True)
    assign_knowledge_base(db, project, archived)

    for kb_id in (unassigned.id, archived.id, 9999):
        response = client.post(base_url(project), json={"knowledge_base_id": kb_id})
        assert response.status_code == 400
        assert response.json() == KNOWLEDGE_BASE_NOT_AVAILABLE
    assert db.scalars(select(Conversation)).all() == []


@pytest.mark.parametrize(
    "body",
    [{}, {"knowledge_base_id": 0}, {"knowledge_base_id": 2**63}, {"knowledge_base_id": None}],
)
def test_create_conversation_invalid_body(
    client: TestClient, session_token: str, project: Project, body: dict[str, Any]
) -> None:
    """knowledge_base_id は必須で、1〜bigint の最大値（外なら 422）。"""
    response = client.post(base_url(project), json=body)

    assert response.status_code == 422


def test_get_conversation_with_sources(
    client: TestClient,
    db: Session,
    session_token: str,
    member: User,
    kb: KnowledgeBase,
    conversation: Conversation,
) -> None:
    """会話の情報と、メッセージ（古い順。応答には根拠）を返す。文書を削除しても根拠は残る。"""
    document = make_ready_document(db, kb, member, "経費精算.md")
    question = add_message(db, conversation, "user", "締め日は？")
    answer = conversations_service.add_assistant_message(
        db,
        conversation.id,
        "25日です。",
        MODEL,
        "completed",
        [
            FoundSource(document.id, "経費精算.md", 2, "締め日は毎月25日とする"),
            FoundSource(document.id, "経費精算.md", 0, "経費精算の規程"),
        ],
    )
    # 文書を削除すると、根拠の document_id は空になる
    db.delete(document)
    db.commit()

    response = client.get(f"{base_url(conversation.project_id)}/{conversation.id}")

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == conversation.id
    assert body["knowledge_base"] == {"id": kb.id, "name": "社内規程"}
    assert [m["id"] for m in body["messages"]] == [question.id, answer.id]
    assert body["messages"][0]["sources"] == []
    assert body["messages"][1]["sources"] == [
        {
            "rank": 1,
            "document_id": None,
            "document_name": "経費精算.md",
            "chunk_index": 2,
            "content": "締め日は毎月25日とする",
        },
        {
            "rank": 2,
            "document_id": None,
            "document_name": "経費精算.md",
            "chunk_index": 0,
            "content": "経費精算の規程",
        },
    ]


def test_rename_and_delete_conversation(
    client: TestClient,
    db: Session,
    session_token: str,
    kb: KnowledgeBase,
    conversation: Conversation,
) -> None:
    """タイトルの変更（200）と削除（204。以降は 404）はチャットと同じ。"""
    url = f"{base_url(conversation.project_id)}/{conversation.id}"

    renamed = client.patch(url, json={"title": "締め日の確認"})

    assert renamed.status_code == 200
    assert renamed.json()["title"] == "締め日の確認"
    assert renamed.json()["knowledge_base"] == {"id": kb.id, "name": "社内規程"}

    deleted = client.delete(url, headers=JSON_HEADERS)

    assert deleted.status_code == 204
    assert client.get(url).status_code == 404
    db.refresh(conversation)
    assert conversation.deleted_at is not None


# ---- 送信とストリーミング ----


@pytest.fixture
def chunks(db: Session, member: User, kb: KnowledgeBase) -> dict[str, DocumentChunk]:
    """ナレッジのチャンク。質問（x 軸の向き）とのコサイン距離が近い順に a・b・c・d・e。

    検索の対象外のもの（ready でない文書、ほかのナレッジの文書）は、質問と同じ向きにする。
    """
    doc1 = make_ready_document(db, kb, member, "経費精算.md")
    doc2 = make_ready_document(db, kb, member, "就業規則.md")
    pending = make_ready_document(db, kb, member, "準備中.md", status="pending")
    other_kb = make_knowledge_base(db, name="ほかのナレッジ")
    other_doc = make_ready_document(db, other_kb, member, "ほか.md")
    return {
        "d": add_chunk(db, doc1, 0, "チャンク d", vector(0, 1)),
        "b": add_chunk(db, doc2, 0, "チャンク b", vector(3, 1)),
        "e": add_chunk(db, doc1, 1, "チャンク e", vector(-1, 0)),
        "a": add_chunk(db, doc1, 2, "チャンク a", vector(2, 0)),
        "c": add_chunk(db, doc2, 1, "チャンク c", vector(1, 1)),
        "pending": add_chunk(db, pending, 0, "準備中のチャンク", vector(1, 0)),
        "other": add_chunk(db, other_doc, 0, "ほかのチャンク", vector(1, 0)),
    }


def test_send_message(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    db: Session,
    kb: KnowledgeBase,
    conversation: Conversation,
    chunks: dict[str, DocumentChunk],
) -> None:
    """start → sources → delta… → done の順に返し、応答と根拠を保存する。"""
    response = send(client, conversation)

    assert response.status_code == 200
    assert response.headers["content-type"] == "application/x-ndjson"
    lines = parse_lines(response.text)
    assert [line["type"] for line in lines] == ["start", "sources", "delta", "delta", "done"]

    user_row, assistant_row = saved_messages(db, conversation)
    start = lines[0]
    assert start["conversation"]["id"] == conversation.id
    assert start["conversation"]["title"] == QUESTION
    assert start["conversation"]["knowledge_base"] == {"id": kb.id, "name": "社内規程"}
    assert start["user_message"]["id"] == user_row.id
    assert start["user_message"]["content"] == QUESTION
    assert start["user_message"]["sources"] == []

    # 近い順に4件（ready でない文書・ほかのナレッジのチャンクは探さない）
    doc_of = {key: chunk.document_id for key, chunk in chunks.items()}
    expected_sources = [
        {
            "rank": rank,
            "document_id": doc_of[key],
            "document_name": "経費精算.md" if doc_of[key] == doc_of["a"] else "就業規則.md",
            "chunk_index": chunks[key].chunk_index,
            "content": f"チャンク {key}",
        }
        for rank, key in enumerate(["a", "b", "c", "d"], start=1)
    ]
    assert lines[1]["sources"] == expected_sources

    assert [line["content"] for line in lines[2:4]] == ["締め日は", "25日です。"]
    done = lines[-1]["assistant_message"]
    assert done["id"] == assistant_row.id
    assert done["content"] == "締め日は25日です。"
    assert done["status"] == "completed"
    assert done["model"] == MODEL
    assert done["sources"] == expected_sources

    assert assistant_row.status == "completed"
    # トークン数は、Ollama の最後の行の数を応答に入れる。ユーザーのメッセージは空
    assert (assistant_row.prompt_tokens, assistant_row.completion_tokens) == (26, 120)
    assert (user_row.prompt_tokens, user_row.completion_tokens) == (None, None)
    assert [
        (s.rank, s.document_id, s.document_name, s.chunk_index, s.content)
        for s in saved_sources(db, assistant_row)
    ] == [
        (s["rank"], s["document_id"], s["document_name"], s["chunk_index"], s["content"])
        for s in expected_sources
    ]
    # ユーザーのメッセージには根拠がない
    assert saved_sources(db, user_row) == []
    # 質問だけを、埋め込みのモデルで埋め込む
    assert fake.embed_calls == [(EMBEDDING_MODEL, [QUESTION])]
    db.refresh(conversation)
    assert conversation.updated_at == assistant_row.created_at
    assert conversation.id not in replying_conversations


def test_send_message_prompt_and_history(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
    chunks: dict[str, DocumentChunk],
) -> None:
    """LLM には、システムプロンプト（今回探したチャンク）と、会話の履歴（error を除く）を送る。"""
    add_message(db, conversation, "user", "質問1")
    add_message(db, conversation, "assistant", "答え1")
    add_message(db, conversation, "user", "質問2")
    add_message(db, conversation, "assistant", "失敗", status="error")
    add_message(db, conversation, "user", "質問3")
    add_message(db, conversation, "assistant", "途中", status="interrupted")

    send(client, conversation)

    (call,) = fake.chat_calls
    assert call.model == MODEL
    system = call.messages[0]
    assert system.role == "system"
    assert system.content == SYSTEM_PROMPT_HEAD + (
        "[1] 経費精算.md\nチャンク a\n\n"
        "[2] 就業規則.md\nチャンク b\n\n"
        "[3] 就業規則.md\nチャンク c\n\n"
        "[4] 経費精算.md\nチャンク d"
    )
    assert call.messages[1:] == [
        OllamaChatMessage(role="user", content="質問1"),
        OllamaChatMessage(role="assistant", content="答え1"),
        OllamaChatMessage(role="user", content="質問2"),
        OllamaChatMessage(role="user", content="質問3"),
        OllamaChatMessage(role="assistant", content="途中"),
        OllamaChatMessage(role="user", content=QUESTION),
    ]
    # 検索に使うのは、今回のユーザーのメッセージだけ
    assert fake.embed_calls == [(EMBEDDING_MODEL, [QUESTION])]


def test_send_message_without_chunks(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """チャンクが見つからなければ、空の sources の行を送る。

    参考文書は「（該当する文書はありません）」にする。
    """
    lines = parse_lines(send(client, conversation).text)

    assert [line["type"] for line in lines] == ["start", "sources", "delta", "delta", "done"]
    assert lines[1]["sources"] == []
    assert lines[-1]["assistant_message"]["sources"] == []
    assert fake.chat_calls[0].messages[0].content == (
        SYSTEM_PROMPT_HEAD + "（該当する文書はありません）"
    )


def test_send_message_search_uses_cosine_distance(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    db: Session,
    member: User,
    kb: KnowledgeBase,
    conversation: Conversation,
) -> None:
    """距離はコサイン距離（ベクトルの長さではなく向き）で比べる。"""
    document = make_ready_document(db, kb, member, "規程.md")
    # 長さは近いが向きが違うチャンクと、長さは遠いが向きが同じチャンク
    add_chunk(db, document, 0, "向きが違う", vector(1, 1))
    add_chunk(db, document, 1, "向きが同じ", vector(100, 0))
    fake.embeddings[QUESTION] = vector(math.sqrt(0.5), 0)

    lines = parse_lines(send(client, conversation).text)

    assert [s["content"] for s in lines[1]["sources"]] == ["向きが同じ", "向きが違う"]


# ---- 確認（400） ----


def test_send_message_model_not_allowed(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """プロジェクトで許可していないモデルは 400。メッセージは保存しない。"""
    response = client.post(
        messages_url(conversation), json={"content": QUESTION, "model": "gemma3:270m"}
    )

    assert response.status_code == 400
    assert response.json() == {"detail": "このモデルはこのプロジェクトでは使えません"}
    assert saved_messages(db, conversation) == []


@pytest.mark.parametrize("change", ["unassign", "archive"])
def test_send_message_knowledge_base_not_available(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    db: Session,
    project: Project,
    kb: KnowledgeBase,
    conversation: Conversation,
    change: str,
) -> None:
    """会話のナレッジの割り当てを外した・アーカイブしたら 400。過去の会話は見られる。"""
    if change == "unassign":
        row = db.get(ProjectKnowledgeBase, (project.id, kb.id))
        db.delete(row)
    else:
        kb.is_archived = True
    db.commit()

    response = send(client, conversation)

    assert response.status_code == 400
    assert response.json() == KNOWLEDGE_BASE_NOT_AVAILABLE
    assert saved_messages(db, conversation) == []
    assert fake.embed_calls == []
    assert conversation.id not in replying_conversations
    assert client.get(f"{base_url(project)}/{conversation.id}").status_code == 200


def test_send_message_model_checked_before_knowledge_base(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    db: Session,
    kb: KnowledgeBase,
    conversation: Conversation,
) -> None:
    """モデルの確認（400）を、ナレッジの確認より先に行う。"""
    kb.is_archived = True
    db.commit()

    response = client.post(
        messages_url(conversation), json={"content": QUESTION, "model": "gemma3:270m"}
    )

    assert response.json() == {"detail": "このモデルはこのプロジェクトでは使えません"}


# ---- 埋め込み・Ollama のエラー ----


@pytest.mark.parametrize(
    ("setup", "detail"),
    [
        (lambda fake: setattr(fake, "unavailable", True), "Ollama に接続できません"),
        (
            lambda fake: setattr(fake, "embed_model_not_found", True),
            "埋め込みモデル「granite-embedding:278m」が Ollama にありません",
        ),
        (lambda fake: setattr(fake, "embed_error", OllamaEmbedError()), "応答を作れませんでした"),
        (
            lambda fake: fake.embeddings.__setitem__(QUESTION, [1.0, 0.0]),
            "応答を作れませんでした",
        ),
        (
            lambda fake: setattr(fake, "embed_error", RuntimeError("想定しないエラー")),
            "応答を作れませんでした",
        ),
    ],
    ids=["unavailable", "model-not-found", "embed-error", "dimension", "unexpected"],
)
def test_send_message_embedding_error(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
    chunks: dict[str, DocumentChunk],
    setup: Callable[[FakeOllamaClient], None],
    detail: str,
) -> None:
    """質問の埋め込みに失敗したら、sources の行を送らずに error の行で終わる（根拠なし）。"""
    setup(fake)

    response = send(client, conversation)

    assert response.status_code == 200
    lines = parse_lines(response.text)
    assert [line["type"] for line in lines] == ["start", "error"]
    error = lines[-1]
    assert error["detail"] == detail
    _, assistant_row = saved_messages(db, conversation)
    assert error["assistant_message"]["id"] == assistant_row.id
    assert error["assistant_message"]["status"] == "error"
    assert error["assistant_message"]["content"] == ""
    assert error["assistant_message"]["sources"] == []
    assert assistant_row.status == "error"
    assert saved_sources(db, assistant_row) == []
    assert fake.chat_calls == []
    assert conversation.id not in replying_conversations


@pytest.mark.parametrize(
    ("setup", "detail", "content"),
    [
        (
            lambda fake: setattr(fake, "model_not_found", True),
            "モデル「qwen2.5:0.5b」が Ollama にありません",
            "",
        ),
        (
            lambda fake: setattr(fake, "chat_error", OllamaChatError()),
            "応答を作れませんでした",
            "締め日は25日です。",
        ),
        (
            lambda fake: setattr(fake, "chat_error", OllamaUnavailableError()),
            "Ollama に接続できません",
            "締め日は25日です。",
        ),
    ],
    ids=["model-not-found", "chat-error", "unavailable-midway"],
)
def test_send_message_chat_error_keeps_sources(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
    chunks: dict[str, DocumentChunk],
    setup: Callable[[FakeOllamaClient], None],
    detail: str,
    content: str,
) -> None:
    """根拠を探した後の Ollama のエラーは、それまでの応答を根拠と一緒に error で保存する。"""
    setup(fake)

    lines = parse_lines(send(client, conversation).text)

    assert lines[1]["type"] == "sources"
    error = lines[-1]
    assert error["type"] == "error"
    assert error["detail"] == detail
    assert error["assistant_message"]["content"] == content
    assert [s["content"] for s in error["assistant_message"]["sources"]] == [
        "チャンク a",
        "チャンク b",
        "チャンク c",
        "チャンク d",
    ]
    _, assistant_row = saved_messages(db, conversation)
    assert assistant_row.status == "error"
    assert len(saved_sources(db, assistant_row)) == 4
    # エラーの応答のトークン数は空
    assert (assistant_row.prompt_tokens, assistant_row.completion_tokens) == (None, None)


def test_error_reply_is_not_sent_to_ollama(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    conversation: Conversation,
) -> None:
    """エラーで終わった応答は、次の送信で Ollama に送らない。"""
    fake.unavailable = True
    send(client, conversation, "質問1")
    fake.unavailable = False

    send(client, conversation, "質問2")

    assert fake.chat_calls[-1].messages[1:] == [
        OllamaChatMessage(role="user", content="質問1"),
        OllamaChatMessage(role="user", content="質問2"),
    ]


def test_document_deleted_before_saving_reply(
    db: Session, member: User, kb: KnowledgeBase, conversation: Conversation
) -> None:
    """検索のあと、応答を保存する前に文書が削除されたら、根拠の document_id を空にして保存する。"""
    document = make_ready_document(db, kb, member, "経費精算.md")
    remaining = make_ready_document(db, kb, member, "就業規則.md")
    deleted_id = document.id
    db.delete(document)
    db.commit()

    message = conversations_service.add_assistant_message(
        db,
        conversation.id,
        "答え",
        MODEL,
        "completed",
        [
            FoundSource(deleted_id, "経費精算.md", 0, "削除した文書"),
            FoundSource(remaining.id, "就業規則.md", 1, "残っている文書"),
        ],
    )

    assert [(s.rank, s.document_id, s.content) for s in saved_sources(db, message)] == [
        (1, None, "削除した文書"),
        (2, remaining.id, "残っている文書"),
    ]


# ---- 通信が切れたとき・作成中の 409（ASGI のアプリを直接呼ぶ） ----


@pytest.mark.anyio
async def test_disconnect_saves_interrupted_with_sources(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
    chunks: dict[str, DocumentChunk],
) -> None:
    """画面が通信を切ったら、それまでの応答を、探した根拠と一緒に interrupted で保存する。"""
    fake.chat_chunks = ["途中まで"]
    fake.chat_wait = anyio.Event()
    call = AsgiCall(
        messages_url(conversation), {"content": QUESTION, "model": MODEL}, session_token
    )

    with anyio.fail_after(10):
        async with anyio.create_task_group() as tg:
            tg.start_soon(call.run)
            await call.first_delta.wait()
            call.disconnect.set()

    assert call.status == 200
    assert [line["type"] for line in call.lines()] == ["start", "sources", "delta"]
    assert fake.chat_closed
    _, assistant_row = saved_messages(db, conversation)
    assert assistant_row.status == "interrupted"
    assert assistant_row.content == "途中まで"
    assert len(saved_sources(db, assistant_row)) == 4
    # 停止した応答のトークン数は空
    assert (assistant_row.prompt_tokens, assistant_row.completion_tokens) == (None, None)
    assert conversation.id not in replying_conversations


@pytest.mark.anyio
async def test_disconnect_while_embedding(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
    chunks: dict[str, DocumentChunk],
) -> None:
    """質問の埋め込みの最中に通信が切れたら、空の応答を根拠なしで interrupted で保存する。"""
    fake.embed_wait = anyio.Event()
    call = AsgiCall(
        messages_url(conversation), {"content": QUESTION, "model": MODEL}, session_token
    )

    with anyio.fail_after(10):
        async with anyio.create_task_group() as tg:
            tg.start_soon(call.run)
            while not fake.embed_calls:
                await anyio.sleep(0.01)
            call.disconnect.set()

    assert [line["type"] for line in call.lines()] == ["start"]
    _, assistant_row = saved_messages(db, conversation)
    assert assistant_row.status == "interrupted"
    assert assistant_row.content == ""
    assert saved_sources(db, assistant_row) == []
    assert fake.chat_calls == []
    assert conversation.id not in replying_conversations


@pytest.mark.anyio
async def test_send_while_replying_is_409(
    client: TestClient,
    fake: FakeOllamaClient,
    session_token: str,
    db: Session,
    conversation: Conversation,
) -> None:
    """同じ会話で応答を作成中なら 409（チャットと同じ）。"""
    fake.chat_wait = anyio.Event()
    body = {"content": QUESTION, "model": MODEL}
    first = AsgiCall(messages_url(conversation), body, session_token)
    second = AsgiCall(messages_url(conversation), {**body, "content": "次"}, session_token)

    with anyio.fail_after(10):
        async with anyio.create_task_group() as tg:
            tg.start_soon(first.run)
            await first.first_delta.wait()
            await second.run()
            fake.chat_wait.set()

    assert second.status == 409
    assert first.lines()[-1]["type"] == "done"
    assert [row.content for row in saved_messages(db, conversation)] == [
        QUESTION,
        "締め日は25日です。",
    ]
    assert conversation.id not in replying_conversations
