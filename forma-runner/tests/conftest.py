"""テストの共通設定：本物の Forma のコマンドを使う TestClient。

テストは forma-runner のコンテナの中で動かす（Forma のコマンドがあるため）。
"""

import base64
from collections.abc import Callable, Iterator
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import create_app

# 手本の台本（マグカップ。部品が 1 つにつながる）
MUG_SCRIPT = """\
body = cyl(0.5, 1.0, segs=32, z0=0) | shell(0.08, open_top=true)
handle = arc_tube(center=(0.48, 0, 0.5), rx=0.26, rz=0.28, start=-85, end=85, r=0.065)
mug = body | add(handle)
  | mat("terracotta", color=(0.72, 0.36, 0.24), metallic=0.0, roughness=0.72)
"""

# 離れた 2 つの箱（エラーにはならず、部品が 2 つになる）
SEPARATED_SCRIPT = """\
a = box(0.1, 0.1, 0.1)
b = box(0.1, 0.1, 0.1, at=(0.5, 0, 0))
pair = a | add(b)
"""


@pytest.fixture
def make_client() -> Iterator[Callable[..., TestClient]]:
    """設定の一部を変えた TestClient を作る（例：make_client(time_limit_sec=1)）。"""
    clients: list[TestClient] = []

    def factory(**overrides: object) -> TestClient:
        settings: Settings = replace(get_settings(), **overrides)
        test_client = TestClient(create_app(lambda: settings))
        # with と同じく lifespan（版の確認・説明の読み込み）を動かす
        test_client.__enter__()
        clients.append(test_client)
        return test_client

    yield factory
    for test_client in clients:
        test_client.__exit__(None, None, None)


@pytest.fixture
def client(make_client: Callable[..., TestClient]) -> TestClient:
    return make_client()


def to_base64(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def from_base64(text: str) -> bytes:
    return base64.b64decode(text, validate=True)
