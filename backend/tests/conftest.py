"""テストの共通設定：テスト用 DB の準備と TestClient。"""

import base64
import os

# app を import する前に、テスト環境に切り替える（テスト用 DB を使うため）。
# docker compose exec で実行すると APP_ENV=development が渡されるので、ここで上書きする
os.environ["APP_ENV"] = "test"
# 埋め込みの作業者は始めない（テストでは process_next_document を直接呼ぶ。22_api_rag.md の「4.」）
os.environ["EMBEDDING_WORKER_ENABLED"] = "false"
# 生成の作業者も始めない（テストでは process_next_generation を直接呼ぶ。23_api_image.md の「5.」）
os.environ["IMAGE_WORKER_ENABLED"] = "false"
# 画像の特徴を作る作業者も始めない（テストでは process_next_image を直接呼ぶ。
# 25_api_image_search.md の「4.」）
os.environ["IMAGE_EMBEDDING_WORKER_ENABLED"] = "false"
# 効果音の作業者も始めない（テストでは process_next_sound_generation を直接呼ぶ。
# 27_api_sound.md の「4.」）
os.environ["SOUND_WORKER_ENABLED"] = "false"
# ボイスの作業者も始めない（テストでは process_next_voice_generation を直接呼ぶ。
# 28_api_voice.md の「3.」）
os.environ["VOICE_WORKER_ENABLED"] = "false"

from collections.abc import Iterator
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Protocol

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.api.deps import (
    get_comfyui_client,
    get_forma_runner_client,
    get_image_embedder_client,
    get_ollama_client,
    get_voice_client,
)
from app.core.config import get_settings
from app.core.security import hash_password
from app.db.session import SessionLocal, engine, get_database_url
from app.main import app
from app.models import (
    Conversation,
    Document,
    GeneratedImage,
    ImageGeneration,
    ImageLibrary,
    KnowledgeBase,
    LibraryImage,
    Message,
    Project,
    ProjectImageLibrary,
    ProjectImageModel,
    ProjectKnowledgeBase,
    ProjectLlmModel,
    ProjectLora,
    ProjectMember,
    SoundGeneration,
    User,
    VoiceGeneration,
)
from tests.fake_comfyui import FakeComfyUIClient
from tests.fake_forma_runner import FakeFormaRunnerClient
from tests.fake_image_embedder import (
    CHARACTER_DIMENSIONS,
    FAKE_CHARACTER_MODEL,
    FAKE_SIMILAR_MODEL,
    SIMILAR_DIMENSIONS,
    FakeImageEmbedderClient,
)
from tests.fake_ollama import FakeOllamaClient
from tests.fake_voice import FakeVoiceClient
from tests.vectors import unit_vector

BACKEND_DIR = Path(__file__).resolve().parent.parent

# テスト用のユーザーのパスワード
TEST_PASSWORD = "password-1234"

# メッセージの送信のテストで使う LLM（チャット・RAG で共通）
TEST_LLM_MODEL = "qwen2.5:0.5b"

# 本文のない API も、Content-Type を付けて送る（CSRF 対策の確認を通すため）
JSON_HEADERS = {"Content-Type": "application/json"}

# 複数のテストで確かめるエラーのレスポンス
FORBIDDEN = {"detail": "この操作をする権限がありません"}
PROJECT_NOT_FOUND = {"detail": "プロジェクトが見つかりません"}
CHAT_DISABLED = {"detail": "この機能はこのプロジェクトでは使えません"}
CONVERSATION_NOT_FOUND = {"detail": "会話が見つかりません"}
OLLAMA_UNAVAILABLE = {"detail": "Ollama に接続できません"}
COMFYUI_UNAVAILABLE = {"detail": "ComfyUI に接続できません"}


def parse_datetime(value: str) -> datetime:
    """レスポンスの日時（ISO 8601）を datetime にする。"""
    return datetime.fromisoformat(value)


def _create_test_database(url: str) -> None:
    """テスト用 DB がなければ作成し、pgvector の拡張機能を有効にする。"""
    test_url = make_url(url)
    db_name = test_url.database
    if not db_name:
        raise RuntimeError("TEST_DATABASE_URL に DB 名がありません")

    # CREATE DATABASE はトランザクションの中で実行できないため、AUTOCOMMIT で管理用 DB に接続する
    admin_engine = create_engine(test_url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    try:
        with admin_engine.connect() as conn:
            exists = conn.execute(
                text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": db_name}
            ).scalar()
            if not exists:
                # DB 名はパラメータにできないため、識別子として引用符で囲む
                quoted = conn.dialect.identifier_preparer.quote(db_name)
                conn.execute(text(f"CREATE DATABASE {quoted}"))
    finally:
        admin_engine.dispose()

    test_engine = create_engine(test_url)
    try:
        with test_engine.begin() as conn:
            conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
    finally:
        test_engine.dispose()


@pytest.fixture(scope="session", autouse=True)
def setup_test_database() -> None:
    """テストの開始時に、テスト用 DB を作成して最新の状態にする。"""
    url = get_database_url()

    # 設定の誤りで開発用 DB を壊さないよう、テスト用 DB が開発用 DB と同じなら止める
    if make_url(url).database == make_url(get_settings().database_url).database:
        raise RuntimeError("TEST_DATABASE_URL に開発用 DB と同じ DB が指定されています")

    _create_test_database(url)

    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    # alembic の設定値は % を特別な文字として扱うため、% を重ねて渡す
    alembic_cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    command.upgrade(alembic_cfg, "head")


@pytest.fixture
def client() -> Iterator[TestClient]:
    """API を呼び出すための TestClient。依存関係の差し替えはテストの後に元に戻す。"""
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def clean_tables() -> Iterator[None]:
    """テストの前後に、テーブルのデータを消す（テスト同士が影響し合わないようにする）。

    前にも消すのは、テスト以外で残ったデータ（動作確認など）があっても、正しく確かめるため。
    """
    _truncate_tables()
    yield
    _truncate_tables()


@pytest.fixture
def fake_ollama(client: TestClient) -> FakeOllamaClient:
    """Ollama の呼び出しを偽物に差し替える（差し替えは client のフィクスチャが元に戻す）。"""
    fake = FakeOllamaClient()
    app.dependency_overrides[get_ollama_client] = lambda: fake
    return fake


@pytest.fixture
def fake_comfyui(client: TestClient) -> FakeComfyUIClient:
    """ComfyUI の呼び出しを偽物に差し替える（差し替えは client のフィクスチャが元に戻す）。"""
    fake = FakeComfyUIClient()
    app.dependency_overrides[get_comfyui_client] = lambda: fake
    return fake


@pytest.fixture
def fake_image_embedder(client: TestClient) -> FakeImageEmbedderClient:
    """image-embedder の呼び出しを偽物に差し替える。

    差し替えは client のフィクスチャが元に戻す。画像検索の API のテストで使う。
    """
    fake = FakeImageEmbedderClient()
    app.dependency_overrides[get_image_embedder_client] = lambda: fake
    return fake


@pytest.fixture
def fake_forma_runner(client: TestClient) -> FakeFormaRunnerClient:
    """forma-runner の呼び出しを偽物に差し替える。

    差し替えは client のフィクスチャが元に戻す。3D モデルの API のテストで使う。
    """
    fake = FakeFormaRunnerClient()
    app.dependency_overrides[get_forma_runner_client] = lambda: fake
    return fake


@pytest.fixture
def fake_voice(client: TestClient) -> FakeVoiceClient:
    """voice の呼び出しを偽物に差し替える。

    差し替えは client のフィクスチャが元に戻す。ボイスの API のテストで使う。
    """
    fake = FakeVoiceClient()
    app.dependency_overrides[get_voice_client] = lambda: fake
    return fake


@pytest.fixture(autouse=True)
def fixed_forma_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    """3D モデルの上限（エラーの文に出る秒数・MB）を既定の 10 にそろえる。

    .env の FORMA_TIME_LIMIT_SEC・FORMA_MAX_OUTPUT_MB を変えても、
    テストの結果が変わらないようにする。
    """
    settings = get_settings()
    monkeypatch.setattr(settings, "forma_time_limit_sec", 10.0)
    monkeypatch.setattr(settings, "forma_max_output_mb", 10.0)


def _truncate_tables() -> None:
    with engine.begin() as conn:
        conn.execute(
            text(
                "TRUNCATE generated_images, image_generations, message_sources, document_chunks,"
                " documents, project_knowledge_bases, knowledge_bases, messages, conversations,"
                " project_llm_models, project_image_models, project_loras, project_members,"
                " project_image_libraries, library_images, image_libraries, model3d_items,"
                " sound_generations, voice_generations,"
                " projects, sessions, audit_logs, users"
                " RESTART IDENTITY CASCADE"
            )
        )


@pytest.fixture
def db() -> Iterator[Session]:
    """テストでデータを準備・確認するための DB のセッション。"""
    with SessionLocal() as session:
        yield session


class UserFactory(Protocol):
    """テスト用のユーザーを作る関数の型。"""

    def __call__(
        self,
        login_id: str = ...,
        password: str = ...,
        role: str = ...,
        is_active: bool = ...,
        display_name: str = ...,
    ) -> User: ...


@pytest.fixture
def create_user(db: Session) -> UserFactory:
    """テスト用のユーザーを DB に作る関数を返す。"""

    def _create_user(
        login_id: str = "yamada",
        password: str = TEST_PASSWORD,
        role: str = "user",
        is_active: bool = True,
        display_name: str = "山田",
    ) -> User:
        created_at = datetime.now(UTC)
        user = User(
            login_id=login_id,
            display_name=display_name,
            password_hash=hash_password(password),
            role=role,
            is_active=is_active,
            created_at=created_at,
            updated_at=created_at,
        )
        db.add(user)
        db.commit()
        return user

    return _create_user


class ProjectFactory(Protocol):
    """テスト用のプロジェクトを作る関数の型。"""

    def __call__(
        self,
        name: str = ...,
        description: str = ...,
        chat: bool = ...,
        image: bool = ...,
        rag: bool = ...,
        is_archived: bool = ...,
        image_search: bool = ...,
        model3d: bool = ...,
        sound: bool = ...,
        voice: bool = ...,
    ) -> Project: ...


@pytest.fixture
def create_project(db: Session) -> ProjectFactory:
    """テスト用のプロジェクトを DB に作る関数を返す。"""

    def _create_project(
        name: str = "サンプルプロジェクト",
        description: str = "説明",
        chat: bool = True,
        image: bool = False,
        rag: bool = False,
        is_archived: bool = False,
        image_search: bool = False,
        model3d: bool = False,
        sound: bool = False,
        voice: bool = False,
    ) -> Project:
        created_at = datetime.now(UTC)
        project = Project(
            name=name,
            description=description,
            chat_enabled=chat,
            image_enabled=image,
            rag_enabled=rag,
            image_search_enabled=image_search,
            model3d_enabled=model3d,
            sound_enabled=sound,
            voice_enabled=voice,
            is_archived=is_archived,
            created_at=created_at,
            updated_at=created_at,
        )
        db.add(project)
        db.commit()
        return project

    return _create_project


class MemberFactory(Protocol):
    """テスト用にメンバーを追加する関数の型。"""

    def __call__(
        self, project: Project, user: User, joined_at: datetime | None = ...
    ) -> ProjectMember: ...


@pytest.fixture
def add_member(db: Session) -> MemberFactory:
    """テスト用に、ユーザーをプロジェクトのメンバーに追加する関数を返す。"""

    def _add_member(
        project: Project, user: User, joined_at: datetime | None = None
    ) -> ProjectMember:
        member = ProjectMember(
            project_id=project.id, user_id=user.id, created_at=joined_at or datetime.now(UTC)
        )
        db.add(member)
        db.commit()
        return member

    return _add_member


def login_as(client: TestClient, login_id: str, password: str = TEST_PASSWORD) -> str:
    """ログインして、client に Cookie を設定する。セッションの ID を返す。"""
    response = client.post("/api/auth/login", json={"login_id": login_id, "password": password})
    assert response.status_code == 200, response.text
    return response.cookies["las_session"]


@pytest.fixture
def admin(client: TestClient, create_user: UserFactory) -> User:
    """管理者を作り、ログインしておく。"""
    user = create_user(login_id="admin", role="admin", display_name="管理者")
    login_as(client, "admin")
    return user


class LlmModelAllower(Protocol):
    """テスト用に、プロジェクトで LLM を許可する関数の型。"""

    def __call__(self, project: Project, name: str) -> ProjectLlmModel: ...


@pytest.fixture
def allow_llm_model(db: Session) -> LlmModelAllower:
    """テスト用に、プロジェクトで LLM を許可する（DB に行を作る）関数を返す。"""

    def _allow_llm_model(project: Project, name: str) -> ProjectLlmModel:
        row = ProjectLlmModel(project_id=project.id, model_name=name, created_at=datetime.now(UTC))
        db.add(row)
        db.commit()
        return row

    return _allow_llm_model


def make_conversation(
    db: Session,
    project: Project,
    user: User,
    title: str | None = None,
    created_at: datetime | None = None,
    updated_at: datetime | None = None,
    deleted: bool = False,
    knowledge_base: KnowledgeBase | None = None,
) -> Conversation:
    """テスト用の会話を DB に作る。

    created_at を省くと今の日時、updated_at を省くと created_at にする。
    knowledge_base を指定すると RAG の会話（kind が rag）、省くとチャットの会話にする。
    """
    created = created_at or datetime.now(UTC)
    conversation = Conversation(
        project_id=project.id,
        user_id=user.id,
        title=title,
        created_at=created,
        updated_at=updated_at or created,
        deleted_at=created if deleted else None,
        kind="rag" if knowledge_base is not None else "chat",
        knowledge_base_id=knowledge_base.id if knowledge_base is not None else None,
    )
    db.add(conversation)
    db.commit()
    return conversation


# ---- メッセージの送信のテスト（チャット・RAG で共通） ----


@pytest.fixture
def member(create_user: UserFactory) -> User:
    """会話を使うユーザー（プロジェクトへの参加は、各テストの project フィクスチャで行う）。"""
    return create_user()


@pytest.fixture
def session_token(client: TestClient, member: User) -> str:
    """member でログインし、セッションの ID を返す。"""
    return login_as(client, member.login_id)


def saved_messages(db: Session, conversation: Conversation) -> list[Message]:
    """会話に保存したメッセージを、古い順に DB から読み直して返す。"""
    db.expire_all()
    return list(
        db.scalars(
            select(Message).where(Message.conversation_id == conversation.id).order_by(Message.id)
        )
    )


def add_message(
    db: Session,
    conversation: Conversation,
    role: str,
    content: str,
    status: str = "completed",
    model: str = TEST_LLM_MODEL,
) -> Message:
    """テスト用のメッセージを DB に作る。"""
    row = Message(
        conversation_id=conversation.id,
        role=role,
        content=content,
        model=model,
        status=status,
        created_at=datetime.now(UTC),
    )
    db.add(row)
    db.commit()
    return row


# ---- ナレッジ・文書（22_api_rag.md） ----


def make_knowledge_base(
    db: Session,
    name: str = "社内規程",
    description: str = "就業規則・経費精算のルール",
    is_archived: bool = False,
) -> KnowledgeBase:
    """テスト用のナレッジを DB に作る。"""
    created_at = datetime.now(UTC)
    kb = KnowledgeBase(
        name=name,
        description=description,
        is_archived=is_archived,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(kb)
    db.commit()
    return kb


def make_document(
    db: Session,
    kb: KnowledgeBase,
    created_by: User,
    name: str = "就業規則.md",
    content: str = "第1条 この規則は社員に適用する。",
    status: str = "pending",
    error_message: str | None = None,
) -> Document:
    """テスト用の文書を DB に作る（チャンクは作らない）。"""
    created_at = datetime.now(UTC)
    document = Document(
        knowledge_base_id=kb.id,
        name=name,
        content=content,
        char_count=len(content),
        status=status,
        error_message=error_message,
        chunk_count=0,
        created_by=created_by.id,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(document)
    db.commit()
    return document


def assign_knowledge_base(
    db: Session, project: Project, kb: KnowledgeBase, created_at: datetime | None = None
) -> ProjectKnowledgeBase:
    """テスト用に、プロジェクトにナレッジを割り当てる（DB に行を作る）。"""
    row = ProjectKnowledgeBase(
        project_id=project.id,
        knowledge_base_id=kb.id,
        created_at=created_at or datetime.now(UTC),
    )
    db.add(row)
    db.commit()
    return row


# ---- 画像生成モデル・LoRA の許可（23_api_image.md） ----


def allow_image_model(
    db: Session, project: Project, name: str, created_at: datetime | None = None
) -> ProjectImageModel:
    """テスト用に、プロジェクトで画像生成モデルを許可する（DB に行を作る）。"""
    row = ProjectImageModel(
        project_id=project.id, name=name, created_at=created_at or datetime.now(UTC)
    )
    db.add(row)
    db.commit()
    return row


def allow_lora(
    db: Session, project: Project, name: str, created_at: datetime | None = None
) -> ProjectLora:
    """テスト用に、プロジェクトで LoRA を許可する（DB に行を作る）。"""
    row = ProjectLora(project_id=project.id, name=name, created_at=created_at or datetime.now(UTC))
    db.add(row)
    db.commit()
    return row


# ---- 画像の生成（23_api_image.md の「6.」） ----

# 生成のテストで使う画像生成モデル・LoRA
TEST_IMAGE_MODEL = "v1-5-pruned-emaonly-fp16.safetensors"
TEST_LORA = "lcm-lora-sdv1-5.safetensors"


def make_generation(
    db: Session,
    project: Project,
    user: User,
    status: str = "queued",
    model: str = TEST_IMAGE_MODEL,
    loras: list[dict[str, object]] | None = None,
    batch_size: int = 1,
    sampler: str = "lcm",
    comfyui_prompt_id: str | None = None,
    error_message: str | None = None,
    deleted: bool = False,
    images: list[bytes] | None = None,
    commit: bool = True,
) -> ImageGeneration:
    """テスト用の生成を DB に作る。

    started_at・finished_at は状態に合わせて入れる。images を指定すると、生成した画像も作る。
    commit を False にすると、コミットせずに返す（同時の処理を確かめるため）。
    """
    created_at = datetime.now(UTC)
    generation = ImageGeneration(
        project_id=project.id,
        user_id=user.id,
        status=status,
        prompt="a cute cat",
        negative_prompt="blurry",
        model_name=model,
        loras=loras or [],
        width=512,
        height=512,
        sampler=sampler,
        steps=4,
        cfg=Decimal("1.5"),
        seed=42,
        batch_size=batch_size,
        comfyui_prompt_id=comfyui_prompt_id,
        error_message=error_message,
        created_at=created_at,
        started_at=created_at if status != "queued" else None,
        finished_at=created_at if status in ("completed", "error", "canceled") else None,
        deleted_at=created_at if deleted else None,
    )
    db.add(generation)
    db.flush()
    for index, data in enumerate(images or []):
        db.add(
            GeneratedImage(
                generation_id=generation.id,
                image_index=index,
                data=data,
                byte_size=len(data),
                created_at=created_at,
            )
        )
    if commit:
        db.commit()
    return generation


# ---- 画像ライブラリ・画像（25_api_image_search.md） ----

# テストで使う、形式の先頭（シグネチャ）だけを持つ画像のバイト列（中身は画像として読めない）
TEST_PNG = b"\x89PNG\r\n\x1a\n" + b"png-body"
TEST_JPEG = b"\xff\xd8\xff\xe0" + b"jpeg-body"
TEST_WEBP = b"RIFF\x10\x00\x00\x00WEBPVP8 " + b"webp-body"


def b64(data: bytes) -> str:
    """画像のバイト列を、API に送る base64 の文字列にする。"""
    return base64.b64encode(data).decode("ascii")


def make_image_library(
    db: Session,
    name: str = "キャラクター資料",
    description: str = "公開済みのキャラクターのイラスト",
    is_archived: bool = False,
) -> ImageLibrary:
    """テスト用の画像ライブラリを DB に作る。"""
    created_at = datetime.now(UTC)
    library = ImageLibrary(
        name=name,
        description=description,
        is_archived=is_archived,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(library)
    db.commit()
    return library


def make_library_image(
    db: Session,
    library: ImageLibrary,
    created_by: User,
    name: str = "chara_01.png",
    data: bytes = TEST_PNG,
    content_type: str = "image/png",
    status: str = "pending",
    error_message: str | None = None,
    thumbnail: bytes = b"RIFF-thumbnail-WEBP",
    character: list[float] | None = None,
    similar: list[float] | None = None,
) -> LibraryImage:
    """テスト用のライブラリの画像を DB に作る。

    status が ready のときは、大きさ・サムネイル・特徴・モデル名も入れる（特徴を省くと、
    決まったベクトルにする）。
    """
    created_at = datetime.now(UTC)
    ready = status == "ready"
    image = LibraryImage(
        library_id=library.id,
        name=name,
        content_type=content_type,
        data=data,
        byte_size=len(data),
        width=1200 if ready else None,
        height=1600 if ready else None,
        thumbnail=thumbnail if ready else None,
        character_embedding=(character or unit_vector(0, CHARACTER_DIMENSIONS)) if ready else None,
        similar_embedding=(similar or unit_vector(0, SIMILAR_DIMENSIONS)) if ready else None,
        character_model=FAKE_CHARACTER_MODEL if ready else None,
        similar_model=FAKE_SIMILAR_MODEL if ready else None,
        status=status,
        error_message=error_message,
        created_by=created_by.id,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(image)
    db.commit()
    return image


def assign_image_library(
    db: Session, project: Project, library: ImageLibrary, created_at: datetime | None = None
) -> ProjectImageLibrary:
    """テスト用に、プロジェクトに画像ライブラリを割り当てる（DB に行を作る）。"""
    row = ProjectImageLibrary(
        project_id=project.id,
        library_id=library.id,
        created_at=created_at or datetime.now(UTC),
    )
    db.add(row)
    db.commit()
    return row


# ---- 効果音（27_api_sound.md） ----


def make_sound_generation(
    db: Session,
    project: Project,
    user: User,
    status: str = "queued",
    seconds: float = 3.0,
    steps: int = 25,
    comfyui_prompt_id: str | None = None,
    error_message: str | None = None,
    deleted: bool = False,
    audio: bytes | None = None,
    commit: bool = True,
) -> SoundGeneration:
    """テスト用の効果音の生成を DB に作る。

    started_at・finished_at は状態に合わせて入れる。audio を指定すると、音と大きさも入れる。
    commit を False にすると、コミットせずに返す（同時の処理を確かめるため）。
    """
    created_at = datetime.now(UTC)
    generation = SoundGeneration(
        project_id=project.id,
        user_id=user.id,
        status=status,
        prompt="three knocks on a wooden door",
        negative_prompt="noise",
        seconds=seconds,
        steps=steps,
        seed=42,
        comfyui_prompt_id=comfyui_prompt_id,
        audio=audio,
        audio_size=len(audio) if audio is not None else None,
        error_message=error_message,
        created_at=created_at,
        started_at=created_at if status != "queued" else None,
        finished_at=created_at if status in ("completed", "error", "canceled") else None,
        deleted_at=created_at if deleted else None,
    )
    db.add(generation)
    if commit:
        db.commit()
    else:
        db.flush()
    return generation


def make_voice_generation(
    db: Session,
    project: Project,
    user: User,
    status: str = "queued",
    voice: str = "jvnv-F1-jp",
    style: str = "Neutral",
    error_message: str | None = None,
    deleted: bool = False,
    audio: bytes | None = None,
    audio_seconds: float | None = None,
) -> VoiceGeneration:
    """テスト用のボイスの生成を DB に作る。

    started_at・finished_at は状態に合わせて入れる。audio を指定すると、音と大きさも入れる。
    """
    created_at = datetime.now(UTC)
    generation = VoiceGeneration(
        project_id=project.id,
        user_id=user.id,
        status=status,
        text="本日の会議は午後三時からです。",
        voice=voice,
        style=style,
        speed=1.0,
        style_weight=1.0,
        pitch=1.0,
        audio=audio,
        audio_size=len(audio) if audio is not None else None,
        audio_seconds=audio_seconds if audio_seconds is not None else (4.2 if audio else None),
        error_message=error_message,
        created_at=created_at,
        started_at=created_at if status != "queued" else None,
        finished_at=created_at if status in ("completed", "error", "canceled") else None,
        deleted_at=created_at if deleted else None,
    )
    db.add(generation)
    db.commit()
    return generation
