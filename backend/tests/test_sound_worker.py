"""効果音の作業者（app/services/sound_worker.py）のテスト。27_api_sound.md の「4.」「9.」。

作業者のループは起動時に始めず（SOUND_WORKER_ENABLED=false）、1件を処理する関数を
偽物の ComfyUI で直接呼ぶ。取り出し・待ち・取り消しの共通の処理
（app/services/comfyui_jobs.py・generation_jobs.py）の細かい動きは、画像生成の作業者のテスト（test_image_worker.py）で確かめている。
ここでは効果音に固有の部分と、主な流れを確かめる。
"""

import asyncio

import anyio
import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session, undefer

import app.main as main
from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models import ImageGeneration, Project, SoundGeneration, User
from app.services.comfyui import ComfyUIClient, ComfyUIError, ComfyUIPromptResult
from app.services.image_worker import process_next_generation
from app.services.sound_worker import (
    mark_interrupted_sound_generations,
    process_next_sound_generation,
    run_sound_worker,
)
from app.services.sound_workflow import (
    CHECKPOINT_NODE_ID,
    LATENT_NODE_ID,
    SAMPLER_NODE_ID,
    TEXT_ENCODER_NODE_ID,
)
from tests.conftest import (
    TEST_IMAGE_MODEL,
    ProjectFactory,
    UserFactory,
    make_generation,
    make_sound_generation,
)
from tests.fake_comfyui import FakeComfyUIClient, fake_audio_bytes

# テストでの確認の間隔（秒）
POLL = 0.01
SOUND_MODEL = "stable-audio-open-1.0.safetensors"
TEXT_ENCODER = "t5-base.safetensors"


@pytest.fixture
def user(create_user: UserFactory) -> User:
    return create_user()


@pytest.fixture
def project(create_project: ProjectFactory) -> Project:
    return create_project(image=True, sound=True)


@pytest.fixture
def fake() -> FakeComfyUIClient:
    """効果音のモデルのファイルがある、生成に成功する ComfyUI の偽物。"""
    fake = FakeComfyUIClient()
    fake.checkpoints = [TEST_IMAGE_MODEL, SOUND_MODEL]
    fake.text_encoders = [TEXT_ENCODER]
    return fake


@pytest.fixture(autouse=True)
def sound_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    """モデルのファイル名を既定値にそろえる（.env の値に左右されないように）。"""
    settings = get_settings()
    monkeypatch.setattr(settings, "sound_model", SOUND_MODEL)
    monkeypatch.setattr(settings, "sound_text_encoder", TEXT_ENCODER)


def _reload(db: Session, generation: SoundGeneration) -> SoundGeneration:
    db.expire_all()
    reloaded = db.scalars(
        select(SoundGeneration)
        .where(SoundGeneration.id == generation.id)
        .options(undefer(SoundGeneration.audio))
    ).one()
    return reloaded


def _image_status(db: Session, generation: ImageGeneration) -> str:
    db.expire_all()
    status = db.scalar(select(ImageGeneration.status).where(ImageGeneration.id == generation.id))
    assert status is not None
    return status


def _set_status(generation_id: int, status: str) -> None:
    """生成の状態を変える（取り消しの API の代わり。作業者とは別のセッションで行う）。"""
    with SessionLocal() as other:
        other.execute(
            update(SoundGeneration).where(SoundGeneration.id == generation_id).values(status=status)
        )
        other.commit()


async def _process(fake: FakeComfyUIClient, timeout_seconds: float = 5.0) -> bool:
    return await process_next_sound_generation(fake, POLL, timeout_seconds)  # type: ignore[arg-type]


async def _wait_until(condition: object, timeout: float = 5.0) -> None:
    """条件が満たされるまで待つ（作業者が別のタスクで進むのを待つため）。"""
    assert callable(condition)
    with anyio.fail_after(timeout):
        while not condition():
            await anyio.sleep(0.01)


@pytest.mark.anyio
async def test_completed_and_audio_saved(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """ComfyUI で生成し、音と大きさを保存して completed にする。履歴は後片付けする。"""
    generation = make_sound_generation(db, project, user, seconds=4, steps=30)

    assert await _process(fake) is True

    reloaded = _reload(db, generation)
    assert reloaded.status == "completed"
    assert reloaded.started_at is not None
    assert reloaded.finished_at is not None
    assert reloaded.error_message is None
    assert reloaded.comfyui_prompt_id == "prompt-1"
    assert reloaded.audio == fake_audio_bytes("prompt-1")
    assert reloaded.audio_size == len(fake_audio_bytes("prompt-1"))
    # 送ったワークフロー（モデルのファイル名は設定値から）
    workflow = fake.queued["prompt-1"]
    assert workflow[CHECKPOINT_NODE_ID]["inputs"]["ckpt_name"] == SOUND_MODEL
    assert workflow[TEXT_ENCODER_NODE_ID]["inputs"]["clip_name"] == TEXT_ENCODER
    assert workflow[LATENT_NODE_ID]["inputs"]["seconds"] == 4
    assert workflow[SAMPLER_NODE_ID]["inputs"]["steps"] == 30
    assert workflow[SAMPLER_NODE_ID]["inputs"]["seed"] == 42
    assert [audio.type for audio in fake.audio_requests] == ["temp"]
    assert fake.image_requests == []
    assert fake.deleted_histories == ["prompt-1"]


@pytest.mark.anyio
async def test_uses_model_names_from_settings(
    db: Session,
    project: Project,
    user: User,
    fake: FakeComfyUIClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """モデルのファイル名は SOUND_MODEL・SOUND_TEXT_ENCODER の値を使う。"""
    settings = get_settings()
    monkeypatch.setattr(settings, "sound_model", "other-audio.safetensors")
    monkeypatch.setattr(settings, "sound_text_encoder", "t5-other.safetensors")
    fake.checkpoints.append("other-audio.safetensors")
    fake.text_encoders.append("t5-other.safetensors")
    make_sound_generation(db, project, user)

    await _process(fake)

    workflow = fake.queued["prompt-1"]
    assert workflow[CHECKPOINT_NODE_ID]["inputs"]["ckpt_name"] == "other-audio.safetensors"
    assert workflow[TEXT_ENCODER_NODE_ID]["inputs"]["clip_name"] == "t5-other.safetensors"


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("setup", "name"),
    [
        (lambda fake: setattr(fake, "checkpoints", [TEST_IMAGE_MODEL]), SOUND_MODEL),
        (lambda fake: setattr(fake, "text_encoders", []), TEXT_ENCODER),
    ],
    ids=["model", "text-encoder"],
)
async def test_missing_file_is_error(
    db: Session,
    project: Project,
    user: User,
    fake: FakeComfyUIClient,
    setup: object,
    name: str,
) -> None:
    """モデルのファイルが ComfyUI になければ、生成を依頼せずに error にする。"""
    generation = make_sound_generation(db, project, user)
    assert callable(setup)
    setup(fake)

    assert await _process(fake) is True

    reloaded = _reload(db, generation)
    assert reloaded.status == "error"
    assert reloaded.error_message == f"効果音のモデル「{name}」が ComfyUI にありません"
    assert reloaded.finished_at is not None
    assert fake.queued == {}
    assert reloaded.audio is None


@pytest.mark.anyio
async def test_unavailable_is_error(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """ComfyUI に接続できなければ error（ComfyUI に接続できません）。"""
    generation = make_sound_generation(db, project, user)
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
    """/prompt のエラー・実行のエラー・想定しない例外は error（効果音を生成できませんでした）。"""
    generation = make_sound_generation(db, project, user)
    assert callable(setup)
    setup(fake)

    await _process(fake)

    reloaded = _reload(db, generation)
    assert reloaded.status == "error"
    assert reloaded.error_message == "効果音を生成できませんでした"
    assert reloaded.audio is None


@pytest.mark.anyio
async def test_no_audio_is_error(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """成功しても PreviewAudio の音がなければ error。"""
    generation = make_sound_generation(db, project, user)

    async def no_audio(prompt_id: str) -> ComfyUIPromptResult:
        return ComfyUIPromptResult(succeeded=True, images={}, audio={})

    fake.get_history = no_audio  # type: ignore[method-assign]

    await _process(fake)

    reloaded = _reload(db, generation)
    assert reloaded.status == "error"
    assert reloaded.error_message == "効果音を生成できませんでした"
    assert fake.deleted_histories == ["prompt-1"]


@pytest.mark.anyio
async def test_timeout_is_error_and_cancels(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """上限の時間を過ぎても終わらなければ、ComfyUI に取り消しを送って error にする。"""
    generation = make_sound_generation(db, project, user)
    fake.generation = "never"

    await _process(fake, timeout_seconds=0.05)

    reloaded = _reload(db, generation)
    assert reloaded.status == "error"
    assert reloaded.error_message == "時間内に生成が終わりませんでした"
    assert fake.canceled == ["prompt-1"]


@pytest.mark.anyio
async def test_canceled_while_polling(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """確かめている途中で取り消されたら、待つのをやめる（状態は canceled のまま）。"""
    generation = make_sound_generation(db, project, user)
    fake.generation = "never"
    fake.on_history = lambda: _set_status(generation.id, "canceled")

    assert await _process(fake, timeout_seconds=60) is True

    reloaded = _reload(db, generation)
    assert reloaded.status == "canceled"
    assert reloaded.error_message is None
    assert reloaded.audio is None


@pytest.mark.anyio
async def test_canceled_before_save_keeps_no_audio(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """生成が終わったときに取り消されていたら、音は保存しない。"""
    generation = make_sound_generation(db, project, user)
    fake.on_history = lambda: _set_status(generation.id, "canceled")

    await _process(fake)

    reloaded = _reload(db, generation)
    assert reloaded.status == "canceled"
    assert reloaded.audio is None
    assert reloaded.audio_size is None


@pytest.mark.anyio
async def test_image_and_sound_queues_are_separate(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """効果音の作業者は効果音の生成だけを、画像生成の作業者は画像の生成だけを処理する。"""
    image = make_generation(db, project, user)
    sound = make_sound_generation(db, project, user)

    assert await _process(fake) is True
    assert await _process(fake) is False
    assert _reload(db, sound).status == "completed"
    assert _image_status(db, image) == "queued"

    assert await process_next_generation(fake, POLL, 5.0) is True  # type: ignore[arg-type]
    assert _image_status(db, image) == "completed"


def test_mark_interrupted_sound_generations(db: Session, project: Project, user: User) -> None:
    """起動時に、running の効果音の生成を error（生成が中断されました）にする。

    ほかの状態と、画像の生成は変えない。
    """
    running = make_sound_generation(db, project, user, status="running", comfyui_prompt_id="p")
    queued = make_sound_generation(db, project, user, status="queued")
    image_running = make_generation(db, project, user, status="running")

    assert mark_interrupted_sound_generations() == 1

    reloaded = _reload(db, running)
    assert reloaded.status == "error"
    assert reloaded.error_message == "生成が中断されました"
    assert reloaded.finished_at is not None
    assert _reload(db, queued).status == "queued"
    assert _image_status(db, image_running) == "running"


@pytest.mark.anyio
async def test_run_sound_worker(
    db: Session, project: Project, user: User, fake: FakeComfyUIClient
) -> None:
    """ループ：起動時に running を error にし、待っている生成を順に処理し、
    生成がなければ待ってから確かめ直す（あとから作った生成も処理する）。"""
    stuck = make_sound_generation(db, project, user, status="running")
    make_sound_generation(db, project, user)

    def statuses() -> list[str]:
        db.expire_all()
        return list(db.scalars(select(SoundGeneration.status).order_by(SoundGeneration.id)))

    async with anyio.create_task_group() as tg:
        tg.start_soon(run_sound_worker, fake, POLL, 5.0, 0.01)
        await _wait_until(lambda: statuses() == ["error", "completed"])
        make_sound_generation(db, project, user)
        await _wait_until(lambda: statuses() == ["error", "completed", "completed"])
        tg.cancel_scope.cancel()

    assert _reload(db, stuck).error_message == "生成が中断されました"
    assert list(fake.queued) == ["prompt-1", "prompt-2"]


@pytest.mark.anyio
async def test_lifespan_starts_and_stops_sound_worker(monkeypatch: pytest.MonkeyPatch) -> None:
    """起動時（lifespan）に効果音の作業者を1つ始める。

    止めるのは、ComfyUI の HTTP クライアントを閉じる前。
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

    monkeypatch.setattr(main, "run_sound_worker", fake_worker)
    monkeypatch.setattr(get_settings(), "sound_worker_enabled", True)

    async with main.lifespan(main.app):
        with anyio.fail_after(5):
            await started.wait()

    assert len(clients) == 1
    assert isinstance(clients[0], ComfyUIClient)
    assert client_open_when_cancelled == [True]
