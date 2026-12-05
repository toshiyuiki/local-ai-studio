"""生成の作業者（app/services/image_worker.py）のテスト。23_api_image.md の「5.」「9.」。

作業者のループは起動時に始めず（IMAGE_WORKER_ENABLED=false）、1件を処理する関数を
偽物の ComfyUI で直接呼ぶ。確認の間隔・上限の時間は、引数で短くする。
"""

import asyncio
import logging

import anyio
import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session

import app.main as main
import app.services.image_worker as image_worker
from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models import GeneratedImage, ImageGeneration, Project, User
from app.services.comfyui import (
    ComfyUIClient,
    ComfyUIError,
    ComfyUIPromptResult,
    ComfyUIUnavailableError,
)
from app.services.image_worker import (
    mark_interrupted_generations,
    process_next_generation,
    run_image_worker,
)
from app.services.image_workflow import LATENT_NODE_ID, SAMPLER_NODE_ID
from tests.conftest import (
    TEST_IMAGE_MODEL,
    TEST_LORA,
    ProjectFactory,
    UserFactory,
    make_generation,
)
from tests.fake_comfyui import FakeComfyUIClient, fake_image_bytes

# テストでの確認の間隔（秒）
POLL = 0.01


@pytest.fixture
def user(create_user: UserFactory) -> User:
    return create_user()


@pytest.fixture
def project(create_project: ProjectFactory) -> Project:
    return create_project(image=True)


@pytest.fixture
def fake() -> FakeComfyUIClient:
    """モデルと LoRA のファイルがある、生成に成功する ComfyUI の偽物。"""
    fake = FakeComfyUIClient()
    fake.checkpoints = [TEST_IMAGE_MODEL]
    fake.loras = [TEST_LORA, "detail.safetensors"]
    return fake


def _reload(db: Session, generation: ImageGeneration) -> ImageGeneration:
    db.expire_all()
    reloaded = db.get(ImageGeneration, generation.id)
    assert reloaded is not None
    return reloaded


def _images(db: Session, generation: ImageGeneration) -> list[tuple[int, bytes, int]]:
    db.expire_all()
    rows = db.execute(
        select(GeneratedImage.image_index, GeneratedImage.data, GeneratedImage.byte_size)
        .where(GeneratedImage.generation_id == generation.id)
        .order_by(GeneratedImage.image_index)
    ).all()
    return [tuple(row) for row in rows]


def _set_status(generation_id: int, status: str) -> None:
    """生成の状態を変える（取り消しの API の代わり。作業者とは別のセッションで行う）。"""
    with SessionLocal() as other:
        other.execute(
            update(ImageGeneration).where(ImageGeneration.id == generation_id).values(status=status)
        )
        other.commit()


async def _process(fake: FakeComfyUIClient, timeout_seconds: float = 5.0) -> bool:
    return await process_next_generation(fake, POLL, timeout_seconds)  # type: ignore[arg-type]


async def _wait_until(condition: object, timeout: float = 5.0) -> None:
    """条件が満たされるまで待つ（作業者が別のタスクで進むのを待つため）。"""
    assert callable(condition)
    with anyio.fail_after(timeout):
        while not condition():
            await anyio.sleep(0.01)


@pytest.mark.anyio
async def test_completed_and_images_saved(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """ComfyUI で生成し、画像をまとめて保存して completed にする。履歴は後片付けする。"""
    generation = make_generation(
        db, project, user, batch_size=2, loras=[{"name": TEST_LORA, "strength": 0.8}]
    )

    assert await _process(fake) is True

    reloaded = _reload(db, generation)
    assert reloaded.status == "completed"
    assert reloaded.started_at is not None
    assert reloaded.finished_at is not None
    assert reloaded.error_message is None
    assert reloaded.comfyui_prompt_id == "prompt-1"
    expected = [fake_image_bytes("prompt-1", 0), fake_image_bytes("prompt-1", 1)]
    assert _images(db, generation) == [(i, data, len(data)) for i, data in enumerate(expected)]
    # 送ったワークフロー
    workflow = fake.queued["prompt-1"]
    assert workflow[LATENT_NODE_ID]["inputs"]["batch_size"] == 2
    assert workflow[SAMPLER_NODE_ID]["inputs"]["seed"] == 42
    assert workflow[SAMPLER_NODE_ID]["inputs"]["cfg"] == 1.5
    lora_nodes = [n for n in workflow.values() if n["class_type"] == "LoraLoader"]
    assert [(n["inputs"]["lora_name"], n["inputs"]["strength_model"]) for n in lora_nodes] == [
        (TEST_LORA, 0.8)
    ]
    assert [image.type for image in fake.image_requests] == ["temp", "temp"]
    assert fake.deleted_histories == ["prompt-1"]
    assert fake.canceled == []


@pytest.mark.anyio
async def test_process_oldest_queued_first(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """queued の生成を ID の古い順に1件ずつ処理する。ほかの状態の生成は処理しない。"""
    done = make_generation(db, project, user, status="completed")
    canceled = make_generation(db, project, user, status="canceled")
    first = make_generation(db, project, user)
    second = make_generation(db, project, user)

    assert await _process(fake) is True
    assert _reload(db, first).status == "completed"
    assert _reload(db, second).status == "queued"

    assert await _process(fake) is True
    assert await _process(fake) is False
    assert _reload(db, second).status == "completed"
    assert _reload(db, done).status == "completed"
    assert _reload(db, canceled).status == "canceled"
    assert list(fake.queued) == ["prompt-1", "prompt-2"]


@pytest.mark.anyio
async def test_running_while_generating(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """生成の間は running になり、started_at が入る。"""
    generation = make_generation(db, project, user)
    statuses: list[tuple[str, bool]] = []

    def record() -> None:
        reloaded = _reload(db, generation)
        statuses.append((reloaded.status, reloaded.started_at is not None))

    fake.on_history = record

    await _process(fake)

    assert statuses == [("running", True)]


@pytest.mark.anyio
async def test_polls_until_finished(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """終わるまで、結果を繰り返し確かめる。"""
    generation = make_generation(db, project, user)
    fake.generation = "never"

    def finish_on_third_call() -> None:
        if len(fake.history_calls) == 3:
            fake.generation = "success"

    fake.on_history = finish_on_third_call

    await _process(fake)

    assert fake.history_calls == ["prompt-1"] * 3
    assert _reload(db, generation).status == "completed"


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("loras", "setup", "message"),
    [
        (
            [],
            lambda fake: setattr(fake, "checkpoints", ["other.safetensors"]),
            f"画像生成モデル「{TEST_IMAGE_MODEL}」が ComfyUI にありません",
        ),
        (
            [{"name": TEST_LORA, "strength": 1.0}, {"name": "gone.safetensors", "strength": 1.0}],
            lambda fake: None,
            "LoRA「gone.safetensors」が ComfyUI にありません",
        ),
    ],
    ids=["model", "lora"],
)
async def test_missing_file_is_error(
    db: Session,
    project: Project,
    user: User,
    fake: FakeComfyUIClient,
    loras: list[dict[str, object]],
    setup: object,
    message: str,
) -> None:
    """モデル・LoRA のファイルが ComfyUI になければ、生成を依頼せずに error にする。"""
    generation = make_generation(db, project, user, loras=loras)
    assert callable(setup)
    setup(fake)

    assert await _process(fake) is True

    reloaded = _reload(db, generation)
    assert reloaded.status == "error"
    assert reloaded.error_message == message
    assert reloaded.finished_at is not None
    assert fake.queued == {}
    assert _images(db, generation) == []


@pytest.mark.anyio
async def test_unavailable_is_error(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """ComfyUI に接続できなければ error（ComfyUI に接続できません）。"""
    generation = make_generation(db, project, user)
    fake.unavailable = True

    await _process(fake)

    reloaded = _reload(db, generation)
    assert reloaded.status == "error"
    assert reloaded.error_message == "ComfyUI に接続できません"


@pytest.mark.anyio
@pytest.mark.parametrize(
    "setup",
    [
        lambda fake: setattr(fake, "prompt_error", ComfyUIError()),
        lambda fake: setattr(fake, "generation", "error"),
        lambda fake: setattr(fake, "prompt_error", RuntimeError("想定しない")),
    ],
    ids=["prompt-400", "execution-error", "unexpected"],
)
async def test_comfyui_error_is_error(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient, setup: object
) -> None:
    """/prompt のエラー・実行のエラー・想定しない例外は error（画像を生成できませんでした）。"""
    generation = make_generation(db, project, user)
    assert callable(setup)
    setup(fake)

    await _process(fake)

    reloaded = _reload(db, generation)
    assert reloaded.status == "error"
    assert reloaded.error_message == "画像を生成できませんでした"
    assert reloaded.finished_at is not None
    assert _images(db, generation) == []


@pytest.mark.anyio
async def test_execution_error_cleans_history(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """ComfyUI の実行のエラーでも、履歴は後片付けする。"""
    make_generation(db, project, user)
    fake.generation = "error"

    await _process(fake)

    assert fake.deleted_histories == ["prompt-1"]


@pytest.mark.anyio
async def test_no_images_is_error(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """成功しても PreviewImage の画像がなければ error。"""
    generation = make_generation(db, project, user, batch_size=1)

    async def no_images(prompt_id: str) -> ComfyUIPromptResult:
        return ComfyUIPromptResult(succeeded=True, images={})

    fake.get_history = no_images  # type: ignore[method-assign]

    await _process(fake)

    reloaded = _reload(db, generation)
    assert reloaded.status == "error"
    assert reloaded.error_message == "画像を生成できませんでした"


@pytest.mark.anyio
async def test_unexpected_error_is_logged(
    db: Session,
    project: Project,
    user: User,
    fake: FakeComfyUIClient,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """想定しない例外はログに出す。"""
    make_generation(db, project, user)
    fake.prompt_error = RuntimeError("想定しない")

    with caplog.at_level(logging.ERROR, logger="app.services.comfyui_jobs"):
        await _process(fake)

    assert any(record.exc_info for record in caplog.records)


@pytest.mark.anyio
async def test_timeout_is_error_and_cancels(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """上限の時間を過ぎても終わらなければ、ComfyUI に取り消しを送って error にする。"""
    generation = make_generation(db, project, user)
    fake.generation = "never"

    await _process(fake, timeout_seconds=0.05)

    reloaded = _reload(db, generation)
    assert reloaded.status == "error"
    assert reloaded.error_message == "時間内に生成が終わりませんでした"
    assert fake.canceled == ["prompt-1"]
    assert len(fake.history_calls) >= 2
    assert _images(db, generation) == []


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("error", "message"),
    [
        (ComfyUIUnavailableError(), "ComfyUI に接続できません"),
        (ComfyUIError(), "画像を生成できませんでした"),
    ],
    ids=["unavailable", "error"],
)
async def test_history_failure_cancels_in_comfyui(
    db: Session,
    project: Project,
    user: User,
    fake: FakeComfyUIClient,
    error: Exception,
    message: str,
) -> None:
    """ComfyUI に送ったあとの結果の確認で失敗したら、取り消しと履歴の削除を送って error にする。"""
    generation = make_generation(db, project, user)

    async def failing_history(prompt_id: str) -> ComfyUIPromptResult | None:
        raise error

    fake.get_history = failing_history  # type: ignore[method-assign]

    await _process(fake)

    reloaded = _reload(db, generation)
    assert reloaded.status == "error"
    assert reloaded.error_message == message
    assert fake.canceled == ["prompt-1"]
    assert fake.deleted_histories == ["prompt-1"]


@pytest.mark.anyio
async def test_canceled_while_polling(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """確かめている途中で取り消されたら、待つのをやめる（状態は canceled のまま）。"""
    generation = make_generation(db, project, user)
    fake.generation = "never"
    fake.on_history = lambda: _set_status(generation.id, "canceled")

    assert await _process(fake, timeout_seconds=60) is True

    reloaded = _reload(db, generation)
    assert reloaded.status == "canceled"
    assert reloaded.error_message is None
    assert fake.history_calls == ["prompt-1"]
    assert _images(db, generation) == []


@pytest.mark.anyio
async def test_canceled_before_save_keeps_no_images(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """生成が終わったときに取り消されていたら、画像は保存しない。"""
    generation = make_generation(db, project, user, batch_size=2)
    fake.on_history = lambda: _set_status(generation.id, "canceled")

    await _process(fake)

    reloaded = _reload(db, generation)
    assert reloaded.status == "canceled"
    assert _images(db, generation) == []


@pytest.mark.anyio
async def test_canceled_before_prompt_id_saved(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """ComfyUI に送った直後（prompt_id を保存する前）に取り消されたら、作業者が取り消しを送る。"""
    generation = make_generation(db, project, user)
    fake.on_queue = lambda: _set_status(generation.id, "canceled")

    await _process(fake)

    reloaded = _reload(db, generation)
    assert reloaded.status == "canceled"
    assert reloaded.comfyui_prompt_id == "prompt-1"
    assert fake.canceled == ["prompt-1"]
    assert fake.history_calls == []


@pytest.mark.anyio
async def test_history_cleanup_failure_does_not_matter(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """履歴の後片付けに失敗しても、生成は completed になる。"""
    generation = make_generation(db, project, user)

    async def fail(prompt_id: str) -> None:
        raise ComfyUIError

    fake.delete_history = fail  # type: ignore[method-assign]

    await _process(fake)

    assert _reload(db, generation).status == "completed"


def test_mark_interrupted_generations(db: Session, project: Project, user: User) -> None:
    """起動時に、running の生成を error（生成が中断されました）にする。ほかの状態は変えない。"""
    running = make_generation(db, project, user, status="running", comfyui_prompt_id="p")
    queued = make_generation(db, project, user, status="queued")
    completed = make_generation(db, project, user, status="completed")

    assert mark_interrupted_generations() == 1

    reloaded = _reload(db, running)
    assert reloaded.status == "error"
    assert reloaded.error_message == "生成が中断されました"
    assert reloaded.finished_at is not None
    assert _reload(db, queued).status == "queued"
    assert _reload(db, completed).status == "completed"


@pytest.mark.anyio
async def test_run_image_worker(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """ループ：起動時に running を error にし、待っている生成を順に処理し、
    生成がなければ待ってから確かめ直す（あとから作った生成も処理する）。"""
    stuck = make_generation(db, project, user, status="running")
    queued = make_generation(db, project, user)

    def statuses() -> list[str]:
        db.expire_all()
        return list(db.scalars(select(ImageGeneration.status).order_by(ImageGeneration.id)))

    async with anyio.create_task_group() as tg:
        tg.start_soon(run_image_worker, fake, POLL, 5.0, 0.01)
        await _wait_until(lambda: statuses() == ["error", "completed"])
        make_generation(db, project, user)
        await _wait_until(lambda: statuses() == ["error", "completed", "completed"])
        tg.cancel_scope.cancel()

    assert _reload(db, stuck).error_message == "生成が中断されました"
    assert _reload(db, queued).comfyui_prompt_id == "prompt-1"
    assert list(fake.queued) == ["prompt-1", "prompt-2"]


@pytest.mark.anyio
async def test_worker_continues_after_db_error(
    db: Session, project: Project, user: User, monkeypatch: pytest.MonkeyPatch
) -> None:
    """起動時の処理が失敗しても、作業者は止まらずにもう一度試す。"""
    stuck = make_generation(db, project, user, status="running")
    calls: list[str] = []
    original = image_worker.mark_interrupted_generations

    def flaky() -> int:
        calls.append("mark")
        if len(calls) == 1:
            raise RuntimeError("DB に接続できません")
        return original()

    monkeypatch.setattr(image_worker, "mark_interrupted_generations", flaky)

    async with anyio.create_task_group() as tg:
        tg.start_soon(run_image_worker, FakeComfyUIClient(), POLL, 5.0, 0.01)
        await _wait_until(lambda: _reload(db, stuck).status == "error")
        tg.cancel_scope.cancel()

    assert calls[:2] == ["mark", "mark"]


@pytest.mark.anyio
async def test_lifespan_starts_and_stops_image_worker(monkeypatch: pytest.MonkeyPatch) -> None:
    """起動時（lifespan）に生成の作業者を1つ始め、終了時に止める。

    止めるのは、ComfyUI の HTTP クライアントを閉じる前（app/main.py の lifespan）。
    テストの設定では作業者を始めないため、ここだけ有効にし、作業者は偽物に差し替える。
    """
    started = asyncio.Event()
    clients: list[object] = []
    client_open_when_cancelled: list[bool] = []

    async def fake_worker(comfyui: ComfyUIClient) -> None:
        clients.append(comfyui)
        started.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            client_open_when_cancelled.append(not main.app.state.comfyui_http.is_closed)
            raise

    monkeypatch.setattr(main, "run_image_worker", fake_worker)
    monkeypatch.setattr(get_settings(), "image_worker_enabled", True)

    async with main.lifespan(main.app):
        with anyio.fail_after(5):
            await started.wait()
        assert not main.app.state.comfyui_http.is_closed

    assert len(clients) == 1
    assert isinstance(clients[0], ComfyUIClient)
    assert client_open_when_cancelled == [True]
    assert main.app.state.comfyui_http.is_closed
