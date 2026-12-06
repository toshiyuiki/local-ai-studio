"""画像の特徴を作る作業者（app/services/image_embedding_worker.py）のテスト。

25_api_image_search.md の「4.」。作業者のループは起動時に始めず
（IMAGE_EMBEDDING_WORKER_ENABLED=false）、1枚を処理する関数を偽物の image-embedder で直接呼ぶ。
起動時・終了時の処理（lifespan）は、作業者を偽物に差し替えて確かめる。
"""

import asyncio
import logging

import anyio
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.main as main
import app.services.image_embedding_worker as worker
from app.core.config import get_settings
from app.models import ImageLibrary, LibraryImage, User
from app.services.image_embedder import (
    ImageEmbedderClient,
    ImageEmbedderError,
    ImageEmbedderInvalidImageError,
    ImageEmbedderTooManyPixelsError,
)
from app.services.image_embedding_worker import (
    IMAGE_EMBEDDING_FAILED_MESSAGE,
    process_next_image,
    reset_processing_images,
    run_image_embedding_worker,
)
from tests.conftest import (
    TEST_JPEG,
    TEST_PNG,
    UserFactory,
    make_image_library,
    make_library_image,
)
from tests.fake_image_embedder import (
    CHARACTER_DIMENSIONS,
    FAKE_CHARACTER_MODEL,
    FAKE_SIMILAR_MODEL,
    SIMILAR_DIMENSIONS,
    FakeImageEmbedderClient,
    fake_thumbnail,
)
from tests.vectors import unit_vector


@pytest.fixture
def user(create_user: UserFactory) -> User:
    return create_user(login_id="admin", role="admin")


@pytest.fixture
def library(db: Session) -> ImageLibrary:
    return make_image_library(db)


def _reload(db: Session, image: LibraryImage) -> LibraryImage | None:
    """画像を DB から読み直す（削除されていれば None）。"""
    image_id = image.id
    db.expire_all()
    return db.get(LibraryImage, image_id)


async def _wait_until(condition: object, timeout: float = 5.0) -> None:
    """条件が満たされるまで待つ（作業者が別のタスクで進むのを待つため）。"""
    assert callable(condition)
    with anyio.fail_after(timeout):
        while not condition():
            await anyio.sleep(0.01)


@pytest.mark.anyio
async def test_process_image_ready(db: Session, user: User, library: ImageLibrary) -> None:
    """画像のバイト列を送り、大きさ・サムネイル・2つの特徴とモデル名を入れて ready にする。"""
    image = make_library_image(db, library, user, data=TEST_PNG)
    fake = FakeImageEmbedderClient()
    fake.character[TEST_PNG] = unit_vector(3, CHARACTER_DIMENSIONS)
    fake.similar[TEST_PNG] = unit_vector(4, SIMILAR_DIMENSIONS)
    fake.width, fake.height = 640, 480
    old_updated_at = image.updated_at

    processed = await process_next_image(fake)

    assert processed is True
    assert fake.calls == [TEST_PNG]
    reloaded = _reload(db, image)
    assert reloaded is not None
    assert reloaded.status == "ready"
    assert (reloaded.width, reloaded.height) == (640, 480)
    assert reloaded.thumbnail == fake_thumbnail(TEST_PNG)
    assert list(reloaded.character_embedding or []) == pytest.approx(
        unit_vector(3, CHARACTER_DIMENSIONS)
    )
    assert list(reloaded.similar_embedding or []) == pytest.approx(
        unit_vector(4, SIMILAR_DIMENSIONS)
    )
    assert reloaded.character_model == FAKE_CHARACTER_MODEL
    assert reloaded.similar_model == FAKE_SIMILAR_MODEL
    assert reloaded.error_message is None
    assert reloaded.updated_at > old_updated_at


@pytest.mark.anyio
async def test_process_oldest_pending_first(db: Session, user: User, library: ImageLibrary) -> None:
    """pending の画像を ID の古い順に1枚ずつ処理する。ほかの状態の画像は処理しない。"""
    make_library_image(db, library, user, name="error.png", status="error", error_message="x")
    make_library_image(db, library, user, name="ready.png", status="ready")
    first = make_library_image(db, library, user, name="1.png", data=TEST_PNG)
    second = make_library_image(
        db, library, user, name="2.jpg", data=TEST_JPEG, content_type="image/jpeg"
    )
    fake = FakeImageEmbedderClient()

    assert await process_next_image(fake) is True
    first_after = _reload(db, first)
    second_after = _reload(db, second)
    assert first_after is not None and first_after.status == "ready"
    assert second_after is not None and second_after.status == "pending"

    assert await process_next_image(fake) is True
    assert await process_next_image(fake) is False
    assert fake.calls == [TEST_PNG, TEST_JPEG]
    statuses = dict(db.execute(select(LibraryImage.name, LibraryImage.status)).all())
    assert statuses == {
        "error.png": "error",
        "ready.png": "ready",
        "1.png": "ready",
        "2.jpg": "ready",
    }


@pytest.mark.anyio
async def test_image_is_processing_while_embedding(
    db: Session, user: User, library: ImageLibrary
) -> None:
    """特徴を作っている間は processing になる。"""
    image = make_library_image(db, library, user)
    fake = FakeImageEmbedderClient()
    fake.wait = anyio.Event()

    async with anyio.create_task_group() as tg:
        tg.start_soon(process_next_image, fake)
        await _wait_until(lambda: fake.calls)
        reloaded = _reload(db, image)
        assert reloaded is not None
        assert reloaded.status == "processing"
        fake.wait.set()

    reloaded = _reload(db, image)
    assert reloaded is not None
    assert reloaded.status == "ready"


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("setup", "message"),
    [
        (
            lambda fake: setattr(fake, "unavailable", True),
            "画像の特徴を作るサービスに接続できません",
        ),
        (
            lambda fake: setattr(fake, "error", ImageEmbedderInvalidImageError()),
            "画像として読み込めませんでした",
        ),
        (
            lambda fake: setattr(fake, "error", ImageEmbedderTooManyPixelsError()),
            "画像の画素数が多すぎます（4,000 万画素まで）",
        ),
        (
            lambda fake: setattr(fake, "error", ImageEmbedderError()),
            "画像の特徴を作れませんでした",
        ),
        (
            lambda fake: setattr(fake, "error", RuntimeError("想定しない")),
            "画像の特徴を作れませんでした",
        ),
    ],
)
async def test_process_image_error(
    db: Session, user: User, library: ImageLibrary, setup: object, message: str
) -> None:
    """image-embedder のエラーで error にし、理由を入れる。特徴などは保存しない。"""
    image = make_library_image(db, library, user)
    fake = FakeImageEmbedderClient()
    assert callable(setup)
    setup(fake)

    processed = await process_next_image(fake)

    assert processed is True
    reloaded = _reload(db, image)
    assert reloaded is not None
    assert reloaded.status == "error"
    assert reloaded.error_message == message
    assert reloaded.width is None
    assert reloaded.thumbnail is None
    assert reloaded.character_embedding is None
    assert reloaded.similar_model is None


@pytest.mark.anyio
async def test_unexpected_error_is_logged(
    db: Session, user: User, library: ImageLibrary, caplog: pytest.LogCaptureFixture
) -> None:
    """想定しない例外はログに出す。"""
    make_library_image(db, library, user)
    fake = FakeImageEmbedderClient()
    fake.error = RuntimeError("想定しない")

    with caplog.at_level(logging.ERROR, logger="app.services.image_embedding_worker"):
        await process_next_image(fake)

    assert any(record.exc_info for record in caplog.records)


@pytest.mark.anyio
@pytest.mark.parametrize("unavailable", [False, True], ids=["success", "error"])
async def test_deleted_while_embedding(
    db: Session, user: User, library: ImageLibrary, unavailable: bool
) -> None:
    """特徴を作っている途中で削除された画像は、成功でもエラーでも何も保存しない。"""
    image = make_library_image(db, library, user)
    fake = FakeImageEmbedderClient()
    fake.wait = anyio.Event()
    fake.unavailable = unavailable

    async with anyio.create_task_group() as tg:
        tg.start_soon(process_next_image, fake)
        await _wait_until(lambda: fake.calls)
        db.delete(db.get(LibraryImage, image.id))
        db.commit()
        fake.wait.set()

    assert _reload(db, image) is None


def test_reset_processing_images(db: Session, user: User, library: ImageLibrary) -> None:
    """起動時に、processing の画像を pending に戻す。ほかの状態は変えない。"""
    processing = make_library_image(db, library, user, name="p.png", status="processing")
    ready = make_library_image(db, library, user, name="r.png", status="ready")
    error = make_library_image(db, library, user, name="e.png", status="error", error_message="x")

    assert reset_processing_images() == 1

    statuses = {img.id: _reload(db, img).status for img in (processing, ready, error)}
    assert statuses == {processing.id: "pending", ready.id: "ready", error.id: "error"}


@pytest.mark.anyio
async def test_run_image_embedding_worker(db: Session, user: User, library: ImageLibrary) -> None:
    """ループ：起動時に processing を pending に戻し、待っている画像を順に処理し、
    画像がなければ待ってから確かめ直す（あとから登録した画像も処理する）。"""
    stuck = make_library_image(db, library, user, name="stuck.png", status="processing")
    pending = make_library_image(
        db, library, user, name="pending.jpg", data=TEST_JPEG, content_type="image/jpeg"
    )
    fake = FakeImageEmbedderClient()

    def statuses() -> list[str]:
        db.expire_all()
        return list(db.scalars(select(LibraryImage.status).order_by(LibraryImage.id)).all())

    async with anyio.create_task_group() as tg:
        tg.start_soon(run_image_embedding_worker, fake, 0.01)
        await _wait_until(lambda: statuses() == ["ready", "ready"])
        later = make_library_image(db, library, user, name="later.png")
        await _wait_until(lambda: statuses() == ["ready", "ready", "ready"])
        tg.cancel_scope.cancel()

    assert fake.calls == [TEST_PNG, TEST_JPEG, TEST_PNG]
    assert {stuck.id, pending.id, later.id} == set(db.scalars(select(LibraryImage.id)).all())


def _fail(*_args: object) -> None:
    """DB のエラーの代わりに例外を出す（差し替え用）。"""
    raise RuntimeError("DB に接続できません")


@pytest.mark.anyio
async def test_save_ready_failure_records_error(
    db: Session, user: User, library: ImageLibrary, monkeypatch: pytest.MonkeyPatch
) -> None:
    """保存の段階で DB のエラーが起きたら、processing のまま残さず error にする。"""
    image = make_library_image(db, library, user)
    monkeypatch.setattr(worker, "_save_ready", _fail)

    assert await process_next_image(FakeImageEmbedderClient()) is True

    reloaded = _reload(db, image)
    assert reloaded is not None
    assert reloaded.status == "error"
    assert reloaded.error_message == IMAGE_EMBEDDING_FAILED_MESSAGE


@pytest.mark.anyio
async def test_save_error_failure_returns_to_pending(
    db: Session, user: User, library: ImageLibrary, monkeypatch: pytest.MonkeyPatch
) -> None:
    """error にもできないときは、pending に戻して後でやり直す。"""
    image = make_library_image(db, library, user)
    monkeypatch.setattr(worker, "_save_ready", _fail)
    monkeypatch.setattr(worker, "_save_error", _fail)

    assert await process_next_image(FakeImageEmbedderClient()) is True

    reloaded = _reload(db, image)
    assert reloaded is not None
    assert reloaded.status == "pending"


@pytest.mark.anyio
async def test_worker_retries_reset_after_db_error(
    db: Session, user: User, library: ImageLibrary, monkeypatch: pytest.MonkeyPatch
) -> None:
    """起動時の戻しが失敗しても、作業者は止まらずにもう一度試す。戻しが終わるまでは画像を取り出さない。"""
    stuck = make_library_image(db, library, user, status="processing")
    calls: list[str] = []

    def flaky_reset() -> int:
        calls.append("reset")
        if len(calls) == 1:
            raise RuntimeError("DB に接続できません")
        return reset_processing_images()

    original_process = worker.process_next_image

    async def recording_process(embedder: FakeImageEmbedderClient) -> bool:
        calls.append("process")
        return await original_process(embedder)

    monkeypatch.setattr(worker, "reset_processing_images", flaky_reset)
    monkeypatch.setattr(worker, "process_next_image", recording_process)

    async with anyio.create_task_group() as tg:
        tg.start_soon(run_image_embedding_worker, FakeImageEmbedderClient(), 0.01)
        await _wait_until(lambda: (_reload(db, stuck) or stuck).status == "ready")
        tg.cancel_scope.cancel()

    assert calls[:3] == ["reset", "reset", "process"]


@pytest.mark.anyio
async def test_lifespan_starts_and_stops_worker(monkeypatch: pytest.MonkeyPatch) -> None:
    """起動時（lifespan）に作業者を1つ始め、終了時に止める。

    止めるのは、image-embedder の HTTP クライアントを閉じる前（app/main.py の lifespan）。
    テストの設定では作業者を始めないため、ここだけ有効にし、作業者は偽物に差し替える。
    """
    started = asyncio.Event()
    clients: list[ImageEmbedderClient] = []
    # 止められたときに、HTTP クライアントがまだ開いていたか
    client_open_when_cancelled: list[bool] = []

    async def fake_worker(embedder: ImageEmbedderClient) -> None:
        clients.append(embedder)
        started.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            client_open_when_cancelled.append(not main.app.state.image_embedder_http.is_closed)
            raise

    monkeypatch.setattr(main, "run_image_embedding_worker", fake_worker)
    monkeypatch.setattr(get_settings(), "image_embedding_worker_enabled", True)

    async with main.lifespan(main.app):
        with anyio.fail_after(5):
            await started.wait()
        assert not main.app.state.image_embedder_http.is_closed
        assert str(main.app.state.image_embedder_http.base_url) == "http://image-embedder:8000"

    assert len(clients) == 1
    assert isinstance(clients[0], ImageEmbedderClient)
    assert client_open_when_cancelled == [True]
    assert main.app.state.image_embedder_http.is_closed
