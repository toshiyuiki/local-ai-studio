"""送信の API（NDJSON のストリーミング）のテストで使う道具（チャットと RAG で共通）。"""

import json
from collections.abc import Awaitable, Callable
from typing import Any

import anyio

from app.main import app


def parse_lines(text: str) -> list[dict[str, Any]]:
    """NDJSON を、行ごとの JSON にする。"""
    return [json.loads(line) for line in text.splitlines() if line]


class AsgiCall:
    """ASGI のアプリを直接呼ぶ（TestClient と違い、途中で通信を切れる）。"""

    def __init__(self, url: str, body: dict[str, str], session_token: str) -> None:
        self.url = url
        self.body = json.dumps(body).encode()
        self.session_token = session_token
        self.status: int | None = None
        self.chunks: list[bytes] = []
        # 届いた delta の行の数
        self.delta_count = 0
        # set すると、画面が通信を切ったときと同じく http.disconnect を送る
        self.disconnect = anyio.Event()
        # 最初の delta の行が届いたら set する
        self.first_delta = anyio.Event()
        self._body_sent = False

    def lines(self) -> list[dict[str, Any]]:
        return parse_lines(b"".join(self.chunks).decode())

    async def _receive(self) -> dict[str, Any]:
        if not self._body_sent:
            self._body_sent = True
            return {"type": "http.request", "body": self.body, "more_body": False}
        await self.disconnect.wait()
        return {"type": "http.disconnect"}

    async def _send(self, message: dict[str, Any]) -> None:
        if message["type"] == "http.response.start":
            self.status = message["status"]
        elif message["type"] == "http.response.body":
            chunk = message.get("body", b"")
            self.chunks.append(chunk)
            if b'"type":"delta"' in chunk:
                self.delta_count += 1
                self.first_delta.set()

    async def run(self) -> None:
        headers = [
            (b"host", b"testserver"),
            (b"content-type", b"application/json"),
            (b"content-length", str(len(self.body)).encode()),
            (b"cookie", f"las_session={self.session_token}".encode()),
        ]
        scope = {
            "type": "http",
            # Uvicorn と同じ値（Starlette は、この版では通信が切れたことを receive で知る）
            "asgi": {"version": "3.0", "spec_version": "2.3"},
            "http_version": "1.1",
            "method": "POST",
            "scheme": "http",
            "path": self.url,
            "raw_path": self.url.encode(),
            "query_string": b"",
            "root_path": "",
            "headers": headers,
            "client": ("testclient", 50000),
            "server": ("testserver", 80),
            "state": {},
        }
        receive: Callable[[], Awaitable[dict[str, Any]]] = self._receive
        await app(scope, receive, self._send)  # type: ignore[arg-type]
