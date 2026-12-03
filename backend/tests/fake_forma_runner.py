"""テストで使う、forma-runner の偽物（26_api_model3d.md の「8.」）。

API のテストでは、app.dependency_overrides で get_forma_runner_client をこの偽物に差し替える。
決まったバイト列を GLB・PNG・STL として返す。各 code の 400・接続できない・想定しない応答を選べる。
"""

from app.services.forma_runner import (
    FormaEvalResult,
    FormaRunnerError,
    FormaRunnerUnavailableError,
    FormaScriptError,
)

# 偽物が返すバイト列
FAKE_GLB = b"glTF\x02\x00\x00\x00fake-glb"
FAKE_PREVIEW_PNG = b"\x89PNG\r\n\x1a\nfake-preview"
FAKE_STL = b"\x00" * 80 + b"\x00\x00\x00\x00"
FAKE_GUIDE = "Forma-Pipe (Z-up meters, watertight 3D):\n…\n\n## このアプリで台本を書くときの注意\n"
FAKE_FORMA_VERSION = "0.4.2"


class FakeFormaRunnerClient:
    """FormaRunnerClient の偽物。呼ばれた台本・GLB を記録する。"""

    def __init__(self) -> None:
        # 返す数値（テストで変えられる）
        self.size = (0.116, 0.08, 0.1)
        self.components = 1
        self.warnings: list[str] = ["part 'mug' has 1 micro-sliver faces"]
        # True にすると、接続できないときと同じく FormaRunnerUnavailableError を投げる
        self.unavailable = False
        # True にすると、想定しない応答のときと同じく FormaRunnerError を投げる
        self.broken = False
        # 指定すると、evaluate でこの code の FormaScriptError を投げる
        self.script_error: tuple[str, str] | None = None
        # 呼ばれた台本・変換した GLB・説明を取った回数
        self.scripts: list[str] = []
        self.converted: list[bytes] = []
        self.guide_calls = 0

    def _check(self) -> None:
        if self.unavailable:
            raise FormaRunnerUnavailableError
        if self.broken:
            raise FormaRunnerError

    async def evaluate(self, script: str) -> FormaEvalResult:
        self.scripts.append(script)
        self._check()
        if self.script_error is not None:
            raise FormaScriptError(*self.script_error)
        return FormaEvalResult(
            glb=FAKE_GLB,
            preview_png=FAKE_PREVIEW_PNG,
            size=self.size,
            vertex_count=410,
            face_count=820,
            components=self.components,
            watertight=True,
            warnings=list(self.warnings),
            elapsed_ms=16,
            forma_version=FAKE_FORMA_VERSION,
        )

    async def convert_to_stl(self, glb: bytes) -> bytes:
        self.converted.append(glb)
        self._check()
        return FAKE_STL

    async def guide(self) -> str:
        self.guide_calls += 1
        self._check()
        return FAKE_GUIDE
