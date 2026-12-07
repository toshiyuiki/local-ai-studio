"""ボイスの作業者（app/services/voice_worker.py）のテスト。28_api_voice.md の「3.」「9.」。

作業者のループは起動時に始めず（VOICE_WORKER_ENABLED=false）、1件を処理する関数を
偽物の voice で直接呼ぶ。
"""

import asyncio

import anyio
import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session, undefer

import app.main as main
from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models import Project, SoundGeneration, User, VoiceGeneration
from app.services.voice_client import VoiceClient, VoiceSynthesizeParams
from app.services.voice_worker import (
    mark_interrupted_voice_generations,
    process_next_voice_generation,
    round_seconds,
    run_voice_worker,
)
from tests.conftest import (
    ProjectFactory,
    UserFactory,
    make_sound_generation,
    make_voice_generation,
)
from tests.fake_voice import FAKE_VOICE_FLAC, FakeVoiceClient


@pytest.fixture
def user(create_user: UserFactory) -> User:
    return create_user()


@pytest.fixture
def project(create_project: ProjectFactory) -> Project:
    return create_project(sound=True, voice=True)


@pytest.fixture
def fake() -> FakeVoiceClient:
    return FakeVoiceClient()


def _reload(db: Session, generation: VoiceGeneration) -> VoiceGeneration:
    db.expire_all()
    return db.scalars(
        select(VoiceGeneration)
        .where(VoiceGeneration.id == generation.id)
        .options(undefer(VoiceGeneration.audio))
    ).one()


def _set_status(generation_id: int, status: str) -> None:
    """生成の状態を変える（取り消しの API の代わり。作業者とは別のセッションで行う）。"""
    with SessionLocal() as other:
        other.execute(
            update(VoiceGeneration).where(VoiceGeneration.id == generation_id).values(status=status)
        )
        other.commit()


async def _process(fake: FakeVoiceClient) -> bool:
    return await process_next_voice_generation(fake)  # type: ignore[arg-type]


async def _wait_until(condition: object, timeout: float = 5.0) -> None:
    """条件が満たされるまで待つ（作業者が別のタスクで進むのを待つため）。"""
    assert callable(condition)
    with anyio.fail_after(timeout):
        while not condition():
            await anyio.sleep(0.01)


@pytest.mark.anyio
async def test_completed_and_audio_saved(
    db: Session, project: Project, user: User, fake: FakeVoiceClient
) -> None:
    """voice で声を作り、音・大きさ・長さ（小数第 1 位）を保存して completed にする。"""
    generation = make_voice_generation(db, project, user, voice="jvnv-M1-jp", style="Neutral")
    generation.speed = 1.5
    generation.style_weight = 2.5
    generation.pitch = 0.8
    db.commit()

    assert await _process(fake) is True

    reloaded = _reload(db, generation)
    assert reloaded.status == "completed"
    assert reloaded.started_at is not None
    assert reloaded.finished_at is not None
    assert reloaded.error_message is None
    assert reloaded.audio == FAKE_VOICE_FLAC
    assert reloaded.audio_size == len(FAKE_VOICE_FLAC)
    assert reloaded.audio_seconds == 4.2
    assert fake.synthesized == [
        VoiceSynthesizeParams(
            text="本日の会議は午後三時からです。",
            voice="jvnv-M1-jp",
            style="Neutral",
            speed=1.5,
            style_weight=2.5,
            pitch=0.8,
        )
    ]


@pytest.mark.parametrize(
    ("seconds", "expected"),
    [
        (2.25, 2.3),
        # 2 進数では 2.149… だが、四捨五入で 2.2 にする（round なら 2.1）
        (2.15, 2.2),
        (2.24, 2.2),
        (4.24, 4.2),
        (0.05, 0.1),
        (0.0, 0.0),
        (9999.9, 9999.9),
    ],
)
def test_round_seconds_rounds_half_up(seconds: float, expected: float) -> None:
    """長さは小数第 1 位に四捨五入する（08_backend_additions.md の「14.」の②）。"""
    assert round_seconds(seconds) == expected


@pytest.mark.anyio
async def test_audio_seconds_is_rounded_half_up(
    db: Session, project: Project, user: User, fake: FakeVoiceClient
) -> None:
    """ちょうど半分の長さは、偶数への丸めではなく四捨五入で保存する（2.25 → 2.3）。"""
    generation = make_voice_generation(db, project, user)
    fake.duration_sec = 2.25

    assert await _process(fake) is True

    assert _reload(db, generation).audio_seconds == 2.3


@pytest.mark.anyio
async def test_no_queued_generation(fake: FakeVoiceClient) -> None:
    assert await _process(fake) is False
    assert fake.synthesized == []


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("code", "message"),
    [
        ("bert_not_found", "ボイスの BERT のモデルがありません"),
        ("voice_not_found", "声「jvnv-F1-jp」が見つかりません"),
        ("style_not_found", "声「jvnv-F1-jp」にスタイル「Happy」がありません"),
        ("synthesis_failed", "声を生成できませんでした"),
    ],
)
async def test_synthesize_error_is_error(
    db: Session,
    project: Project,
    user: User,
    fake: FakeVoiceClient,
    code: str,
    message: str,
) -> None:
    """voice の 400 は、code ごとの error_message で error にする。"""
    generation = make_voice_generation(db, project, user, style="Happy")
    fake.synthesize_error = (code, "理由")

    assert await _process(fake) is True

    reloaded = _reload(db, generation)
    assert reloaded.status == "error"
    assert reloaded.error_message == message
    assert reloaded.finished_at is not None
    assert reloaded.audio is None


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("attribute", "message"),
    [
        ("unavailable", "ボイスのサービスに接続できません"),
        ("timeout", "時間内に生成が終わりませんでした"),
        ("broken", "声を生成できませんでした"),
    ],
)
async def test_voice_failure_is_error(
    db: Session,
    project: Project,
    user: User,
    fake: FakeVoiceClient,
    attribute: str,
    message: str,
) -> None:
    """接続できない・時間切れ・想定しない応答は error にする。"""
    generation = make_voice_generation(db, project, user)
    setattr(fake, attribute, True)

    await _process(fake)

    reloaded = _reload(db, generation)
    assert reloaded.status == "error"
    assert reloaded.error_message == message
    assert reloaded.audio is None


@pytest.mark.anyio
async def test_canceled_while_synthesizing_discards_audio(
    db: Session, project: Project, user: User, fake: FakeVoiceClient
) -> None:
    """生成中に取り消されたら、voice の結果を捨てる（状態は canceled のまま）。"""
    generation = make_voice_generation(db, project, user)
    fake.on_synthesize = lambda: _set_status(generation.id, "canceled")

    assert await _process(fake) is True

    reloaded = _reload(db, generation)
    assert reloaded.status == "canceled"
    assert reloaded.error_message is None
    assert reloaded.audio is None
    assert reloaded.audio_size is None
    assert reloaded.audio_seconds is None


@pytest.mark.anyio
async def test_canceled_while_synthesizing_keeps_canceled_on_error(
    db: Session, project: Project, user: User, fake: FakeVoiceClient
) -> None:
    """生成中に取り消され、voice が失敗しても、canceled のまま（error にしない）。"""
    generation = make_voice_generation(db, project, user)
    fake.on_synthesize = lambda: _set_status(generation.id, "canceled")
    fake.unavailable = True

    await _process(fake)

    reloaded = _reload(db, generation)
    assert reloaded.status == "canceled"
    assert reloaded.error_message is None


@pytest.mark.anyio
async def test_processes_in_order_and_only_voice(
    db: Session, project: Project, user: User, fake: FakeVoiceClient
) -> None:
    """古い順に1件ずつ処理する。効果音の生成は処理しない。"""
    sound = make_sound_generation(db, project, user)
    first = make_voice_generation(db, project, user, style="Happy")
    second = make_voice_generation(db, project, user, style="Sad")

    assert await _process(fake) is True
    assert _reload(db, first).status == "completed"
    assert _reload(db, second).status == "queued"
    assert await _process(fake) is True
    assert await _process(fake) is False
    assert [params.style for params in fake.synthesized] == ["Happy", "Sad"]
    db.expire_all()
    assert db.scalar(select(SoundGeneration.status).where(SoundGeneration.id == sound.id)) == (
        "queued"
    )


@pytest.mark.anyio
async def test_skips_finished(
    db: Session, project: Project, user: User, fake: FakeVoiceClient
) -> None:
    """queued でない生成は処理しない。"""
    make_voice_generation(db, project, user, status="canceled")
    make_voice_generation(db, project, user, status="completed", audio=FAKE_VOICE_FLAC)

    assert await _process(fake) is False
    assert fake.synthesized == []


def test_mark_interrupted_voice_generations(db: Session, project: Project, user: User) -> None:
    """起動時に、running のボイスの生成を error（生成が中断されました）にする。

    ほかの状態と、効果音の生成は変えない。
    """
    running = make_voice_generation(db, project, user, status="running")
    queued = make_voice_generation(db, project, user, status="queued")
    sound_running = make_sound_generation(db, project, user, status="running")

    assert mark_interrupted_voice_generations() == 1

    reloaded = _reload(db, running)
    assert reloaded.status == "error"
    assert reloaded.error_message == "生成が中断されました"
    assert reloaded.finished_at is not None
    assert _reload(db, queued).status == "queued"
    db.expire_all()
    assert db.scalar(
        select(SoundGeneration.status).where(SoundGeneration.id == sound_running.id)
    ) == ("running")


@pytest.mark.anyio
async def test_run_voice_worker(
    db: Session, project: Project, user: User, fake: FakeVoiceClient
) -> None:
    """ループ：起動時に running を error にし、待っている生成を順に処理し、
    生成がなければ待ってから確かめ直す（あとから作った生成も処理する）。"""
    stuck = make_voice_generation(db, project, user, status="running")
    make_voice_generation(db, project, user)

    def statuses() -> list[str]:
        db.expire_all()
        return list(db.scalars(select(VoiceGeneration.status).order_by(VoiceGeneration.id)))

    async with anyio.create_task_group() as tg:
        tg.start_soon(run_voice_worker, fake, 0.01)
        await _wait_until(lambda: statuses() == ["error", "completed"])
        make_voice_generation(db, project, user)
        await _wait_until(lambda: statuses() == ["error", "completed", "completed"])
        tg.cancel_scope.cancel()

    assert _reload(db, stuck).error_message == "生成が中断されました"
    assert len(fake.synthesized) == 2


@pytest.mark.anyio
async def test_lifespan_starts_and_stops_voice_worker(monkeypatch: pytest.MonkeyPatch) -> None:
    """起動時（lifespan）にボイスの作業者を1つ始める。

    止めるのは、voice の HTTP クライアントを閉じる前。
    """
    started = asyncio.Event()
    clients: list[object] = []
    client_open_when_cancelled: list[bool] = []

    async def fake_worker(voice: VoiceClient) -> None:
        clients.append(voice)
        started.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            client_open_when_cancelled.append(not main.app.state.voice_http.is_closed)
            raise

    monkeypatch.setattr(main, "run_voice_worker", fake_worker)
    monkeypatch.setattr(get_settings(), "voice_worker_enabled", True)

    async with main.lifespan(main.app):
        with anyio.fail_after(5):
            await started.wait()

    assert len(clients) == 1
    assert isinstance(clients[0], VoiceClient)
    assert client_open_when_cancelled == [True]
