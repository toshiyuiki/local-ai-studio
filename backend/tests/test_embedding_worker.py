"""埋め込みの作業者（app/services/embedding_worker.py）のテスト。22_api_rag.md の「4.」。

作業者のループは起動時に始めず（EMBEDDING_WORKER_ENABLED=false）、1件を処理する関数を
偽物の Ollama で直接呼ぶ。起動時・終了時の処理（lifespan）は、作業者を偽物に差し替えて確かめる。
"""

import asyncio
import logging

import anyio
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.main as main
import app.services.embedding_worker as embedding_worker
from app.core.config import get_settings
from app.models import Document, DocumentChunk, KnowledgeBase, User
from app.models.knowledge import EMBEDDING_DIMENSIONS
from app.services.embedding_worker import (
    EMBEDDING_FAILED_MESSAGE,
    process_next_document,
    reset_processing_documents,
    run_embedding_worker,
)
from app.services.ollama import OllamaClient, OllamaEmbedError
from tests.conftest import UserFactory, make_document, make_knowledge_base
from tests.fake_ollama import FakeOllamaClient, fake_embedding
from tests.vectors import unit_vector

MODEL = "granite-embedding:278m"


@pytest.fixture
def user(create_user: UserFactory) -> User:
    return create_user(login_id="admin", role="admin")


@pytest.fixture
def kb(db: Session) -> KnowledgeBase:
    return make_knowledge_base(db)


def _chunks(db: Session, document_id: int) -> list[DocumentChunk]:
    db.expire_all()
    return list(
        db.scalars(
            select(DocumentChunk)
            .where(DocumentChunk.document_id == document_id)
            .order_by(DocumentChunk.chunk_index)
        ).all()
    )


def _reload(db: Session, document: Document) -> Document | None:
    """文書を DB から読み直す（削除されていれば None）。"""
    document_id = document.id
    db.expire_all()
    return db.get(Document, document_id)


async def _wait_until(condition: object, timeout: float = 5.0) -> None:
    """条件が満たされるまで待つ（作業者が別のタスクで進むのを待つため）。"""
    assert callable(condition)
    with anyio.fail_after(timeout):
        while not condition():
            await anyio.sleep(0.01)


@pytest.mark.anyio
async def test_process_document_ready(db: Session, user: User, kb: KnowledgeBase) -> None:
    """チャンクに分けて埋め込み、まとめて保存して ready にする。"""
    content = "".join(chr(0x4E00 + i) for i in range(1000))
    document = make_document(db, kb, user, content=content)
    fake = FakeOllamaClient()
    fake.embeddings = {content[320:720]: unit_vector(5, EMBEDDING_DIMENSIONS)}
    old_updated_at = document.updated_at

    processed = await process_next_document(fake, MODEL)

    assert processed is True
    reloaded = _reload(db, document)
    assert reloaded is not None
    assert reloaded.status == "ready"
    assert reloaded.chunk_count == 3
    assert reloaded.embedding_model == MODEL
    assert reloaded.error_message is None
    assert reloaded.updated_at > old_updated_at
    chunks = _chunks(db, document.id)
    assert [(c.chunk_index, c.content) for c in chunks] == [
        (0, content[0:400]),
        (1, content[320:720]),
        (2, content[640:1000]),
    ]
    assert list(chunks[0].embedding) == pytest.approx(fake_embedding(content[0:400]))
    assert list(chunks[1].embedding) == pytest.approx(unit_vector(5, EMBEDDING_DIMENSIONS))
    assert fake.embed_calls == [(MODEL, [content[0:400], content[320:720], content[640:1000]])]


@pytest.mark.anyio
async def test_embed_in_batches_of_eight(db: Session, user: User, kb: KnowledgeBase) -> None:
    """8 チャンクずつ Ollama に送る。"""
    # 20 チャンクになる長さ（320 × 19 + 400）
    document = make_document(db, kb, user, content="あ" * (320 * 19 + 400))
    fake = FakeOllamaClient()

    await process_next_document(fake, MODEL)

    assert [len(inputs) for _, inputs in fake.embed_calls] == [8, 8, 4]
    reloaded = _reload(db, document)
    assert reloaded is not None
    assert reloaded.chunk_count == 20
    assert len(_chunks(db, document.id)) == 20


@pytest.mark.anyio
async def test_process_oldest_pending_first(db: Session, user: User, kb: KnowledgeBase) -> None:
    """pending の文書を ID の古い順に1件ずつ処理する。ほかの状態の文書は処理しない。"""
    make_document(db, kb, user, name="error.md", status="error", error_message="x")
    make_document(db, kb, user, name="ready.md", status="ready")
    first = make_document(db, kb, user, name="1.md", content="一")
    second = make_document(db, kb, user, name="2.md", content="二")
    fake = FakeOllamaClient()

    assert await process_next_document(fake, MODEL) is True
    first_after = _reload(db, first)
    second_after = _reload(db, second)
    assert first_after is not None and first_after.status == "ready"
    assert second_after is not None and second_after.status == "pending"

    assert await process_next_document(fake, MODEL) is True
    assert await process_next_document(fake, MODEL) is False
    assert [inputs for _, inputs in fake.embed_calls] == [["一"], ["二"]]
    statuses = dict(db.execute(select(Document.name, Document.status)).all())
    assert statuses == {"error.md": "error", "ready.md": "ready", "1.md": "ready", "2.md": "ready"}


@pytest.mark.anyio
async def test_document_is_processing_while_embedding(
    db: Session, user: User, kb: KnowledgeBase
) -> None:
    """埋め込みの間は processing になる。"""
    document = make_document(db, kb, user)
    fake = FakeOllamaClient()
    fake.embed_wait = anyio.Event()

    async with anyio.create_task_group() as tg:
        tg.start_soon(process_next_document, fake, MODEL)
        await _wait_until(lambda: fake.embed_calls)
        reloaded = _reload(db, document)
        assert reloaded is not None
        assert reloaded.status == "processing"
        fake.embed_wait.set()

    reloaded = _reload(db, document)
    assert reloaded is not None
    assert reloaded.status == "ready"


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("setup", "message"),
    [
        (lambda fake: setattr(fake, "unavailable", True), "Ollama に接続できません"),
        (
            lambda fake: setattr(fake, "embed_model_not_found", True),
            f"埋め込みモデル「{MODEL}」が Ollama にありません",
        ),
        (
            lambda fake: setattr(fake, "embed_error", OllamaEmbedError()),
            "埋め込みを作れませんでした",
        ),
        (
            lambda fake: setattr(fake, "embed_error", RuntimeError("想定しない")),
            "埋め込みを作れませんでした",
        ),
    ],
)
async def test_process_document_error(
    db: Session, user: User, kb: KnowledgeBase, setup: object, message: str
) -> None:
    """Ollama のエラーで error にし、理由を入れる。チャンクは保存しない。"""
    document = make_document(db, kb, user, content="あ" * 1000)
    fake = FakeOllamaClient()
    assert callable(setup)
    setup(fake)

    processed = await process_next_document(fake, MODEL)

    assert processed is True
    reloaded = _reload(db, document)
    assert reloaded is not None
    assert reloaded.status == "error"
    assert reloaded.error_message == message
    assert reloaded.chunk_count == 0
    assert reloaded.embedding_model is None
    assert _chunks(db, document.id) == []


@pytest.mark.anyio
async def test_unexpected_error_is_logged(
    db: Session, user: User, kb: KnowledgeBase, caplog: pytest.LogCaptureFixture
) -> None:
    """想定しない例外はログに出す。"""
    make_document(db, kb, user)
    fake = FakeOllamaClient()
    fake.embed_error = RuntimeError("想定しない")

    with caplog.at_level(logging.ERROR, logger="app.services.embedding_worker"):
        await process_next_document(fake, MODEL)

    assert any(record.exc_info for record in caplog.records)


@pytest.mark.anyio
async def test_wrong_dimensions_is_error(db: Session, user: User, kb: KnowledgeBase) -> None:
    """次元が 768 でなければ error（埋め込みを作れませんでした）。

    後のバッチで違っても、前のバッチのチャンクを保存しない。
    """
    content = "あ" * (320 * 9 + 400)  # 10 チャンク（8 + 2）
    document = make_document(db, kb, user, content=content)
    fake = FakeOllamaClient()
    fake.embeddings = {content[320 * 9 :]: [0.1] * 767}

    await process_next_document(fake, MODEL)

    reloaded = _reload(db, document)
    assert reloaded is not None
    assert reloaded.status == "error"
    assert reloaded.error_message == "埋め込みを作れませんでした"
    assert _chunks(db, document.id) == []


@pytest.mark.anyio
async def test_deleted_while_embedding(db: Session, user: User, kb: KnowledgeBase) -> None:
    """埋め込みの途中で削除された文書は、何も保存しない。"""
    document = make_document(db, kb, user)
    fake = FakeOllamaClient()
    fake.embed_wait = anyio.Event()

    async with anyio.create_task_group() as tg:
        tg.start_soon(process_next_document, fake, MODEL)
        await _wait_until(lambda: fake.embed_calls)
        db.delete(db.get(Document, document.id))
        db.commit()
        fake.embed_wait.set()

    assert _reload(db, document) is None
    assert db.scalars(select(DocumentChunk)).all() == []


@pytest.mark.anyio
async def test_deleted_while_embedding_error(db: Session, user: User, kb: KnowledgeBase) -> None:
    """埋め込みの途中で削除された文書は、エラーでも何も保存しない（例外にもならない）。"""
    document = make_document(db, kb, user)
    fake = FakeOllamaClient()
    fake.embed_wait = anyio.Event()
    fake.unavailable = True

    async with anyio.create_task_group() as tg:
        tg.start_soon(process_next_document, fake, MODEL)
        await _wait_until(lambda: fake.embed_calls)
        db.delete(db.get(Document, document.id))
        db.commit()
        fake.embed_wait.set()

    assert _reload(db, document) is None


def test_reset_processing_documents(db: Session, user: User, kb: KnowledgeBase) -> None:
    """起動時に、processing の文書を pending に戻す。ほかの状態は変えない。"""
    processing = make_document(db, kb, user, name="p.md", status="processing")
    ready = make_document(db, kb, user, name="r.md", status="ready")
    error = make_document(db, kb, user, name="e.md", status="error", error_message="x")

    assert reset_processing_documents() == 1

    statuses = {doc.id: _reload(db, doc).status for doc in (processing, ready, error)}
    assert statuses == {processing.id: "pending", ready.id: "ready", error.id: "error"}


@pytest.mark.anyio
async def test_run_embedding_worker(db: Session, user: User, kb: KnowledgeBase) -> None:
    """ループ：起動時に processing を pending に戻し、待っている文書を順に処理し、
    文書がなければ待ってから確かめ直す（あとから登録した文書も処理する）。"""
    stuck = make_document(db, kb, user, name="stuck.md", status="processing", content="途中")
    pending = make_document(db, kb, user, name="pending.md", content="待ち")
    fake = FakeOllamaClient()

    def statuses() -> list[str]:
        db.expire_all()
        return list(db.scalars(select(Document.status).order_by(Document.id)).all())

    async with anyio.create_task_group() as tg:
        tg.start_soon(run_embedding_worker, fake, MODEL, 0.01)
        await _wait_until(lambda: statuses() == ["ready", "ready"])
        later = make_document(db, kb, user, name="later.md", content="あと")
        await _wait_until(lambda: statuses() == ["ready", "ready", "ready"])
        tg.cancel_scope.cancel()

    assert [inputs for _, inputs in fake.embed_calls] == [["途中"], ["待ち"], ["あと"]]
    assert {stuck.id, pending.id, later.id} == set(db.scalars(select(Document.id)).all())


def _fail(*_args: object) -> None:
    """DB のエラーの代わりに例外を出す（差し替え用）。"""
    raise RuntimeError("DB に接続できません")


@pytest.mark.anyio
async def test_save_ready_failure_records_error(
    db: Session, user: User, kb: KnowledgeBase, monkeypatch: pytest.MonkeyPatch
) -> None:
    """保存の段階で DB のエラーが起きたら、processing のまま残さず error にする。"""
    document = make_document(db, kb, user)
    monkeypatch.setattr(embedding_worker, "_save_ready", _fail)

    assert await process_next_document(FakeOllamaClient(), MODEL) is True

    reloaded = _reload(db, document)
    assert reloaded is not None
    assert reloaded.status == "error"
    assert reloaded.error_message == EMBEDDING_FAILED_MESSAGE
    assert _chunks(db, document.id) == []


@pytest.mark.anyio
async def test_save_error_failure_returns_to_pending(
    db: Session, user: User, kb: KnowledgeBase, monkeypatch: pytest.MonkeyPatch
) -> None:
    """error にもできないときは、pending に戻して後でやり直す。"""
    document = make_document(db, kb, user)
    monkeypatch.setattr(embedding_worker, "_save_ready", _fail)
    monkeypatch.setattr(embedding_worker, "_save_error", _fail)

    assert await process_next_document(FakeOllamaClient(), MODEL) is True

    reloaded = _reload(db, document)
    assert reloaded is not None
    assert reloaded.status == "pending"


@pytest.mark.anyio
async def test_worker_retries_reset_after_db_error(
    db: Session, user: User, kb: KnowledgeBase, monkeypatch: pytest.MonkeyPatch
) -> None:
    """起動時の戻しが失敗しても、作業者は止まらずにもう一度試す。戻しが終わるまでは文書を取り出さない。"""
    stuck = make_document(db, kb, user, name="stuck.md", status="processing", content="途中")
    calls: list[str] = []

    def flaky_reset() -> int:
        calls.append("reset")
        if len(calls) == 1:
            raise RuntimeError("DB に接続できません")
        return reset_processing_documents()

    original_process = embedding_worker.process_next_document

    async def recording_process(ollama: FakeOllamaClient, model: str) -> bool:
        calls.append("process")
        return await original_process(ollama, model)

    monkeypatch.setattr(embedding_worker, "reset_processing_documents", flaky_reset)
    monkeypatch.setattr(embedding_worker, "process_next_document", recording_process)

    async with anyio.create_task_group() as tg:
        tg.start_soon(run_embedding_worker, FakeOllamaClient(), MODEL, 0.01)
        await _wait_until(lambda: (_reload(db, stuck) or stuck).status == "ready")
        tg.cancel_scope.cancel()

    assert calls[:3] == ["reset", "reset", "process"]


@pytest.mark.anyio
async def test_lifespan_starts_and_stops_worker(monkeypatch: pytest.MonkeyPatch) -> None:
    """起動時（lifespan）に作業者を1つ始め、終了時に止める。

    止めるのは、Ollama の HTTP クライアントを閉じる前（app/main.py の lifespan）。
    テストの設定では作業者を始めないため、ここだけ有効にし、作業者は偽物に差し替える。
    """
    started = asyncio.Event()
    calls: list[str] = []
    # 止められたときに、HTTP クライアントがまだ開いていたか
    client_open_when_cancelled: list[bool] = []

    async def fake_worker(ollama: OllamaClient, model: str) -> None:
        calls.append(model)
        started.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            client_open_when_cancelled.append(not main.app.state.ollama_http.is_closed)
            raise

    monkeypatch.setattr(main, "run_embedding_worker", fake_worker)
    monkeypatch.setattr(get_settings(), "embedding_worker_enabled", True)

    async with main.lifespan(main.app):
        with anyio.fail_after(5):
            await started.wait()
        assert not main.app.state.ollama_http.is_closed

    assert calls == [get_settings().embedding_model]
    assert client_open_when_cancelled == [True]
    assert main.app.state.ollama_http.is_closed
