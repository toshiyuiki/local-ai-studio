"""利用量（24_api_usage_audit.md の「2.」「7.」）のテスト。

- 数え方：チャット・RAG の区別、停止・エラーの送信も数える、完了した生成だけ数える、
  削除した会話・生成、アーカイブしたプロジェクト、無効にしたユーザー、メンバーから外れた
  ユーザーの分も数える
- 期間の境目（from を含み、to を含まない）、絞り込み、並び順、自分の分だけが返ること
- 権限（一般ユーザーが /api/admin/usage で 403、ログインしていなければ 401）、期間の 422
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    AuditLog,
    Conversation,
    GeneratedImage,
    ImageGeneration,
    Message,
    Project,
    User,
)
from app.services import conversations as conversations_service
from app.services import usage as usage_service
from app.services.ollama import OllamaChatUsage
from tests.conftest import (
    TEST_LLM_MODEL,
    MemberFactory,
    ProjectFactory,
    UserFactory,
    login_as,
    make_conversation,
    make_generation,
    make_knowledge_base,
)

ADMIN_URL = "/api/admin/usage"
ME_URL = "/api/auth/me/usage"

# 期間（日本時間の 11 月）。from を含み、to を含まない
PERIOD = {"from": "2026-11-01T00:00:00+09:00", "to": "2026-12-01T00:00:00+09:00"}
FROM = datetime(2026, 10, 31, 15, 0, tzinfo=UTC)
TO = datetime(2026, 11, 30, 15, 0, tzinfo=UTC)
# 期間の中の日時
IN_PERIOD = datetime(2026, 11, 10, 3, 0, tzinfo=UTC)

COUNT_NAMES = (
    "chat_messages",
    "rag_messages",
    "prompt_tokens",
    "completion_tokens",
    "image_generations",
    "images",
)


def counts(**values: int) -> dict[str, int]:
    """数の項目（指定しないものは 0）。"""
    return {**dict.fromkeys(COUNT_NAMES, 0), **values}


def usage_row(project: Project, user: User, **values: int) -> dict[str, Any]:
    """応答の1行（名前は今のプロジェクト・ユーザーの値）。"""
    return {
        "project_id": project.id,
        "project_name": project.name,
        "user_id": user.id,
        "login_id": user.login_id,
        "display_name": user.display_name,
        **counts(**values),
    }


def add_message(
    db: Session,
    conversation: Conversation,
    role: str,
    created_at: datetime = IN_PERIOD,
    status: str = "completed",
    prompt_tokens: int | None = None,
    completion_tokens: int | None = None,
) -> Message:
    """テスト用のメッセージを、日時・トークン数を指定して DB に作る。"""
    row = Message(
        conversation_id=conversation.id,
        role=role,
        content="本文",
        model=TEST_LLM_MODEL,
        status=status,
        created_at=created_at,
        prompt_tokens=prompt_tokens,
        completion_tokens=completion_tokens,
    )
    db.add(row)
    db.commit()
    return row


def add_exchange(
    db: Session,
    conversation: Conversation,
    prompt_tokens: int | None = None,
    completion_tokens: int | None = None,
    status: str = "completed",
    created_at: datetime = IN_PERIOD,
) -> None:
    """ユーザーのメッセージと、その応答（1 秒あと）を1組作る。"""
    add_message(db, conversation, "user", created_at)
    add_message(
        db,
        conversation,
        "assistant",
        created_at + timedelta(seconds=1),
        status,
        prompt_tokens,
        completion_tokens,
    )


def add_generation(
    db: Session,
    project: Project,
    user: User,
    status: str = "completed",
    images: int = 1,
    created_at: datetime = IN_PERIOD,
    images_created_at: datetime | None = None,
    deleted: bool = False,
) -> ImageGeneration:
    """テスト用の生成を、日時を指定して DB に作る（画像の日時は、省くと生成と同じ）。"""
    generation = make_generation(
        db, project, user, status=status, images=[b"png"] * images, deleted=deleted
    )
    generation.created_at = created_at
    for image in db.scalars(
        select(GeneratedImage).where(GeneratedImage.generation_id == generation.id)
    ):
        image.created_at = images_created_at or created_at
    db.commit()
    return generation


def get_usage(client: TestClient, url: str = ADMIN_URL, **params: Any) -> dict[str, Any]:
    """利用量を取得する（期間は PERIOD）。"""
    response = client.get(url, params={**PERIOD, **params})
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture
def taro(create_user: UserFactory) -> User:
    return create_user(login_id="taro", display_name="山田太郎")


@pytest.fixture
def hanako(create_user: UserFactory) -> User:
    return create_user(login_id="hanako", display_name="佐藤花子")


@pytest.fixture
def alpha(create_project: ProjectFactory) -> Project:
    return create_project(name="Alpha", rag=True, image=True)


@pytest.fixture
def beta(create_project: ProjectFactory) -> Project:
    return create_project(name="Beta", rag=True, image=True)


# ---- 数え方 ----


def test_admin_usage_counts(
    client: TestClient,
    db: Session,
    admin: User,
    taro: User,
    alpha: Project,
) -> None:
    """チャット・RAG の送信数、トークン数（空は 0）、完了した生成の数・画像の枚数。"""
    chat = make_conversation(db, alpha, taro)
    # 完了・停止・エラーの送信は、どれも送信の数に数える。トークン数は空を 0 として足す
    add_exchange(db, chat, 100, 20)
    add_exchange(db, chat, None, None, status="interrupted")
    add_exchange(db, chat, None, None, status="error")
    add_exchange(db, chat, 5, 3)
    # 削除した会話の分も数える
    deleted = make_conversation(db, alpha, taro, deleted=True)
    add_exchange(db, deleted, 10, 2)
    kb = make_knowledge_base(db)
    rag = make_conversation(db, alpha, taro, knowledge_base=kb)
    add_exchange(db, rag, 1000, 50)
    add_exchange(db, rag, 1, 1)
    # 完了した生成だけを数える（削除した生成も数える）。失敗・取り消し・作成中は数えない
    add_generation(db, alpha, taro, images=2)
    add_generation(db, alpha, taro, images=1, deleted=True)
    add_generation(db, alpha, taro, status="error", images=0)
    add_generation(db, alpha, taro, status="canceled", images=0)
    add_generation(db, alpha, taro, status="queued", images=0)
    add_generation(db, alpha, taro, status="running", images=0)

    body = get_usage(client)

    expected = counts(
        chat_messages=5,
        rag_messages=2,
        prompt_tokens=1116,
        completion_tokens=76,
        image_generations=2,
        images=3,
    )
    assert body == {"rows": [usage_row(alpha, taro, **expected)], "total": expected}


def test_admin_usage_counts_archived_inactive_and_former_members(
    client: TestClient,
    db: Session,
    admin: User,
    taro: User,
    hanako: User,
    alpha: Project,
    add_member: MemberFactory,
) -> None:
    """アーカイブしたプロジェクト、無効にしたユーザー、メンバーから外れたユーザーの分も数える。

    名前は今のプロジェクト・ユーザーの値。
    """
    # taro は alpha のメンバーではない（外れた）。hanako は無効にした
    add_member(alpha, hanako)
    add_exchange(db, make_conversation(db, alpha, taro), 1, 1)
    add_exchange(db, make_conversation(db, alpha, hanako), 2, 2)
    alpha.is_archived = True
    alpha.name = "Alpha（終了）"
    hanako.is_active = False
    hanako.display_name = "佐藤花子（退職）"
    db.commit()

    body = get_usage(client)

    assert body["rows"] == [
        usage_row(alpha, hanako, chat_messages=1, prompt_tokens=2, completion_tokens=2),
        usage_row(alpha, taro, chat_messages=1, prompt_tokens=1, completion_tokens=1),
    ]


def test_admin_usage_order_and_total(
    client: TestClient,
    db: Session,
    admin: User,
    taro: User,
    hanako: User,
    alpha: Project,
    beta: Project,
) -> None:
    """並び順はプロジェクトの名前の順、同じプロジェクトの中はログイン ID の順。合計は行の和。"""
    add_exchange(db, make_conversation(db, beta, taro), 1, 2)
    add_generation(db, beta, hanako, images=4)
    add_exchange(db, make_conversation(db, alpha, taro), 3, 4)
    add_exchange(db, make_conversation(db, alpha, hanako), 5, 6)
    add_exchange(db, make_conversation(db, alpha, hanako), 7, 8)

    body = get_usage(client)

    assert body == {
        "rows": [
            usage_row(alpha, hanako, chat_messages=2, prompt_tokens=12, completion_tokens=14),
            usage_row(alpha, taro, chat_messages=1, prompt_tokens=3, completion_tokens=4),
            usage_row(beta, hanako, image_generations=1, images=4),
            usage_row(beta, taro, chat_messages=1, prompt_tokens=1, completion_tokens=2),
        ],
        "total": counts(
            chat_messages=4,
            prompt_tokens=16,
            completion_tokens=20,
            image_generations=1,
            images=4,
        ),
    }


def test_admin_usage_rows_without_counts_are_excluded(
    client: TestClient,
    db: Session,
    admin: User,
    taro: User,
    hanako: User,
    alpha: Project,
) -> None:
    """どの値も 0 の組は返さない（数えない行しかない・データがない）。"""
    # 応答だけが期間の中にあり、トークン数が空
    add_message(db, make_conversation(db, alpha, taro), "assistant", status="interrupted")
    # 失敗した生成だけ
    add_generation(db, alpha, hanako, status="error", images=0)

    assert get_usage(client) == {"rows": [], "total": counts()}


def test_admin_usage_period_boundary(
    client: TestClient,
    db: Session,
    admin: User,
    taro: User,
    alpha: Project,
) -> None:
    """期間は、それぞれの行の created_at で決める。from の日時を含み、to の日時を含まない。"""
    chat = make_conversation(db, alpha, taro)
    just_before = FROM - timedelta(microseconds=1)
    last = TO - timedelta(microseconds=1)
    # メッセージ：from ちょうどと to の直前を数え、from の直前と to ちょうどは数えない
    add_message(db, chat, "user", FROM)
    add_message(db, chat, "user", last)
    add_message(db, chat, "user", just_before)
    add_message(db, chat, "user", TO)
    add_message(db, chat, "assistant", FROM, prompt_tokens=1, completion_tokens=1)
    add_message(db, chat, "assistant", TO, prompt_tokens=100, completion_tokens=100)
    # 生成：生成の created_at で数える
    add_generation(db, alpha, taro, images=0, created_at=FROM)
    add_generation(db, alpha, taro, images=0, created_at=TO)
    # 画像：画像の行の created_at で数える（生成が期間の外でも、画像が中なら数える）
    add_generation(db, alpha, taro, images=2, created_at=just_before, images_created_at=last)
    add_generation(db, alpha, taro, images=3, created_at=last, images_created_at=TO)

    body = get_usage(client)

    assert body["total"] == counts(
        chat_messages=2, prompt_tokens=1, completion_tokens=1, image_generations=2, images=2
    )


def test_admin_usage_filters(
    client: TestClient,
    db: Session,
    admin: User,
    taro: User,
    hanako: User,
    alpha: Project,
    beta: Project,
) -> None:
    """project_id・user_id で絞り込む（両方を指定したら両方に当たる行だけ）。"""
    add_exchange(db, make_conversation(db, alpha, taro), 1, 1)
    add_exchange(db, make_conversation(db, alpha, hanako), 2, 2)
    add_generation(db, beta, taro, images=1)

    by_project = get_usage(client, project_id=alpha.id)
    by_user = get_usage(client, user_id=taro.id)
    both = get_usage(client, project_id=beta.id, user_id=hanako.id)

    assert [(r["project_id"], r["user_id"]) for r in by_project["rows"]] == [
        (alpha.id, hanako.id),
        (alpha.id, taro.id),
    ]
    assert by_project["total"] == counts(chat_messages=2, prompt_tokens=3, completion_tokens=3)
    assert [(r["project_id"], r["user_id"]) for r in by_user["rows"]] == [
        (alpha.id, taro.id),
        (beta.id, taro.id),
    ]
    assert by_user["total"] == counts(
        chat_messages=1, prompt_tokens=1, completion_tokens=1, image_generations=1, images=1
    )
    assert both == {"rows": [], "total": counts()}


def test_admin_usage_is_not_recorded_in_audit_logs(
    client: TestClient, db: Session, admin: User
) -> None:
    """見るだけの操作のため、操作ログは記録しない。"""
    before = db.scalar(select(func.count()).select_from(AuditLog))

    get_usage(client)
    get_usage(client, ME_URL)

    assert db.scalar(select(func.count()).select_from(AuditLog)) == before


# ---- 自分の利用量 ----


def test_my_usage_returns_only_own_rows(
    client: TestClient,
    db: Session,
    taro: User,
    hanako: User,
    alpha: Project,
    beta: Project,
    add_member: MemberFactory,
) -> None:
    """自分の行だけを返す。メンバーから外れた・アーカイブしたプロジェクトの分も返す。

    project_id・user_id を送っても使わない（ほかのユーザーの分は見えない）。
    """
    add_member(alpha, taro)
    add_exchange(db, make_conversation(db, alpha, taro), 1, 2)
    add_exchange(db, make_conversation(db, alpha, hanako), 50, 50)
    # beta には参加していない（外れた）うえ、アーカイブした
    add_generation(db, beta, taro, images=2)
    add_generation(db, beta, hanako, images=5)
    beta.is_archived = True
    db.commit()
    login_as(client, "taro")

    body = get_usage(client, ME_URL)
    with_params = get_usage(client, ME_URL, user_id=hanako.id, project_id=alpha.id)

    expected = {
        "rows": [
            usage_row(alpha, taro, chat_messages=1, prompt_tokens=1, completion_tokens=2),
            usage_row(beta, taro, image_generations=1, images=2),
        ],
        "total": counts(
            chat_messages=1, prompt_tokens=1, completion_tokens=2, image_generations=1, images=2
        ),
    }
    assert body == expected
    assert with_params == expected


def test_my_usage_empty(client: TestClient, taro: User) -> None:
    """利用がなければ、行は空で合計は 0。"""
    login_as(client, "taro")

    assert get_usage(client, ME_URL) == {"rows": [], "total": counts()}


# ---- 権限・入力の確認 ----


def test_admin_usage_requires_admin(client: TestClient, taro: User) -> None:
    """一般ユーザーは /api/admin/usage で 403、ログインしていなければ 401。"""
    assert client.get(ADMIN_URL, params=PERIOD).status_code == 401
    assert client.get(ME_URL, params=PERIOD).status_code == 401
    login_as(client, "taro")

    response = client.get(ADMIN_URL, params=PERIOD)

    assert response.status_code == 403
    assert response.json() == {"detail": "この操作をする権限がありません"}


INVALID_PERIODS = [
    # from・to は必須
    {},
    {"from": "2026-11-01T00:00:00Z"},
    {"to": "2026-11-02T00:00:00Z"},
    # 日時でない
    {"from": "きのう", "to": "2026-11-02T00:00:00Z"},
    # タイムゾーンのない日時
    {"from": "2026-11-01T00:00:00", "to": "2026-11-02T00:00:00Z"},
    {"from": "2026-11-01T00:00:00Z", "to": "2026-11-02T00:00:00"},
    # from が to と同じ・あと
    {"from": "2026-11-02T00:00:00Z", "to": "2026-11-02T00:00:00Z"},
    {"from": "2026-11-03T00:00:00Z", "to": "2026-11-02T00:00:00Z"},
    # 400 日より長い
    {"from": "2025-01-01T00:00:00Z", "to": "2026-02-05T00:00:01Z"},
]


@pytest.mark.parametrize("params", INVALID_PERIODS)
@pytest.mark.parametrize("url", [ADMIN_URL, ME_URL])
def test_usage_invalid_period(
    client: TestClient, admin: User, url: str, params: dict[str, Any]
) -> None:
    """期間が正しくなければ 422。"""
    response = client.get(url, params=params)

    assert response.status_code == 422, response.text
    assert isinstance(response.json()["detail"], list)


@pytest.mark.parametrize(
    "params",
    [
        {"project_id": "0"},
        {"project_id": "9223372036854775808"},
        {"user_id": "0"},
        {"user_id": "9223372036854775808"},
        {"user_id": "abc"},
    ],
)
def test_admin_usage_invalid_ids(client: TestClient, admin: User, params: dict[str, str]) -> None:
    """project_id・user_id は 1〜bigint の最大値（外れたら 422）。"""
    response = client.get(ADMIN_URL, params={**PERIOD, **params})

    assert response.status_code == 422, response.text


def test_admin_usage_max_ids_are_allowed(client: TestClient, admin: User) -> None:
    """bigint の最大値の ID は使える（当たる行はない）。"""
    body = get_usage(client, project_id="9223372036854775807", user_id="9223372036854775807")

    assert body == {"rows": [], "total": counts()}


@pytest.mark.parametrize("url", [ADMIN_URL, ME_URL])
def test_usage_period_400_days_is_allowed(client: TestClient, admin: User, url: str) -> None:
    """期間がちょうど 400 日なら使える。"""
    response = client.get(
        url, params={"from": "2025-01-01T00:00:00Z", "to": "2026-02-05T00:00:00Z"}
    )

    assert response.status_code == 200


def test_usage_openapi(client: TestClient) -> None:
    """問い合わせの項目の名前と、レスポンスの型の名前（UsageReport・UsageRow・UsageTotal）。"""
    spec = client.get("/api/openapi.json").json()
    admin_parameters = spec["paths"][ADMIN_URL]["get"]["parameters"]
    me_parameters = spec["paths"][ME_URL]["get"]["parameters"]
    schemas = spec["components"]["schemas"]

    assert [p["name"] for p in admin_parameters] == ["from", "to", "project_id", "user_id"]
    assert [p["name"] for p in me_parameters] == ["from", "to"]
    assert all(p["required"] for p in me_parameters)
    for url in (ADMIN_URL, ME_URL):
        response_schema = spec["paths"][url]["get"]["responses"]["200"]["content"][
            "application/json"
        ]["schema"]
        assert response_schema == {"$ref": "#/components/schemas/UsageReport"}
    assert list(schemas["UsageRow"]["properties"]) == [
        "project_id",
        "project_name",
        "user_id",
        "login_id",
        "display_name",
        *COUNT_NAMES,
    ]
    assert list(schemas["UsageTotal"]["properties"]) == list(COUNT_NAMES)


# ---- 応答の保存（トークン数。34_data_usage_audit.md の「1.」） ----


@pytest.mark.parametrize(
    ("status", "expected"),
    [("completed", (26, 120)), ("interrupted", (None, None)), ("error", (None, None))],
)
def test_add_assistant_message_tokens_only_when_completed(
    db: Session, taro: User, alpha: Project, status: str, expected: tuple[Any, Any]
) -> None:
    """トークン数は、完了した応答のときだけ保存する。

    最後の行を受け取ったあとに通信が切れた（停止）ときも、停止の応答として空にする。
    """
    conversation = make_conversation(db, alpha, taro)
    usage = OllamaChatUsage(prompt_tokens=26, completion_tokens=120)

    message = conversations_service.add_assistant_message(
        db, conversation.id, "応答", TEST_LLM_MODEL, status, usage=usage
    )

    assert (message.prompt_tokens, message.completion_tokens) == expected


def test_count_columns_rejects_unknown_name() -> None:
    """数の列を作る関数に、数の項目にない名前を渡すと ValueError になる。"""
    with pytest.raises(ValueError, match="数の項目ではありません"):
        usage_service._count_columns(chat_message=func.count())
