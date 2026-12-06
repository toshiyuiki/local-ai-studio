"""forma-runner の呼び出し（26_api_model3d.md の「2.」）。

API には get_forma_runner_client（app/api/deps.py）で渡す。テストでは偽物に差し替える。
"""

import base64
from dataclasses import dataclass
from typing import Any

import httpx2

from app.models.model3d import MODEL3D_FORMA_VERSION_MAX_LENGTH
from app.services.http_service import (
    decode_base64,
    is_non_negative_int,
    parse_finite_number,
    raise_for_status,
    read_code_message_detail,
    read_json,
)

# 接続は 5 秒、読み込みは 60 秒（1 本は最大 10 秒だが、ほかの人の計算を待つことがあるため）
FORMA_RUNNER_TIMEOUT = httpx2.Timeout(60.0, connect=5.0)

# forma-runner の POST /eval が 400 で返す code（26_api_model3d.md の「2.」）
SCRIPT_ERROR_CODES = frozenset(
    {"load_not_allowed", "timeout", "script_error", "crashed", "too_large"}
)
# 保存する Forma の注意の最大の件数（36_data_model3d.md）
MAX_WARNINGS = 10


class FormaRunnerUnavailableError(Exception):
    """forma-runner に接続できない・タイムアウト。"""


class FormaRunnerError(Exception):
    """forma-runner がほかのエラーの応答を返した・想定しない形の応答。"""


class FormaScriptError(Exception):
    """台本から 3D モデルを作れなかった（POST /eval の 400）。"""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(f"{code}: {message}")
        # load_not_allowed・timeout・script_error・crashed・too_large
        self.code = code
        # Forma のエラーの文（script_error のときに利用者に見せる）
        self.message = message


@dataclass(frozen=True)
class FormaEvalResult:
    """POST /eval の結果。"""

    glb: bytes
    preview_png: bytes
    # 外形の寸法（メートル。x・y・z）
    size: tuple[float, float, float]
    vertex_count: int
    face_count: int
    components: int
    watertight: bool
    warnings: list[str]
    elapsed_ms: int
    forma_version: str


def create_http_client(base_url: str) -> httpx2.AsyncClient:
    """forma-runner を呼ぶ HTTP クライアントを作る（起動時に1つ作り、終了時に閉じる）。"""
    return httpx2.AsyncClient(base_url=base_url, timeout=FORMA_RUNNER_TIMEOUT)


class FormaRunnerClient:
    """forma-runner の API を呼ぶ。"""

    def __init__(self, http: httpx2.AsyncClient) -> None:
        self._http = http

    async def evaluate(self, script: str) -> FormaEvalResult:
        """台本から GLB・プレビュー・数値を作る（POST /eval）。

        - 接続できない・タイムアウトは FormaRunnerUnavailableError
        - 台本から作れないとき（400）は FormaScriptError
        - ほかのエラーの応答・想定しない形の応答・ほかの httpx2 の例外は FormaRunnerError
        """
        response = await self._request("POST", "/eval", json={"script": script})
        if response.status_code == httpx2.codes.BAD_REQUEST:
            code, message = read_code_message_detail(response, FormaRunnerError)
            if code not in SCRIPT_ERROR_CODES:
                raise FormaRunnerError
            raise FormaScriptError(code, message)
        return _parse_eval_result(read_json(response, FormaRunnerError))

    async def convert_to_stl(self, glb: bytes) -> bytes:
        """GLB をバイナリの STL にする（POST /convert）。

        - 接続できない・タイムアウトは FormaRunnerUnavailableError
        - 400（GLB として読めない invalid_glb、時間切れの timeout、異常終了の crashed）・
          想定しない応答は FormaRunnerError（保存した GLB なので、どれも起きないはず）
        """
        response = await self._request(
            "POST", "/convert", json={"glb": base64.b64encode(glb).decode("ascii"), "format": "stl"}
        )
        data = read_json(response, FormaRunnerError)
        if not isinstance(data, dict):
            raise FormaRunnerError
        return decode_base64(data.get("data"), FormaRunnerError)

    async def guide(self) -> str:
        """LLM 用の説明（GET /guide）。"""
        response = await self._request("GET", "/guide")
        raise_for_status(response, FormaRunnerError)
        text = response.text
        if not text.strip():
            raise FormaRunnerError
        return text

    async def _request(self, method: str, path: str, **kwargs: Any) -> httpx2.Response:
        """forma-runner を呼ぶ。

        接続できない・タイムアウトは FormaRunnerUnavailableError、ほかの httpx2 の例外
        （応答の圧縮が壊れているなど）は FormaRunnerError（04_backend_base.md の「17.」）。
        """
        try:
            return await self._http.request(method, path, **kwargs)
        except httpx2.TransportError as error:
            raise FormaRunnerUnavailableError from error
        except httpx2.HTTPError as error:
            raise FormaRunnerError from error


def _parse_size(value: Any) -> tuple[float, float, float]:
    """外形の寸法（3 つの 0 以上の有限の数）を読む。"""
    if not isinstance(value, list) or len(value) != 3:
        raise FormaRunnerError
    x, y, z = (parse_finite_number(item, FormaRunnerError, non_negative=True) for item in value)
    return x, y, z


def _parse_eval_result(data: Any) -> FormaEvalResult:
    """POST /eval の応答（26_api_model3d.md の「2.」）を読む。"""
    if not isinstance(data, dict):
        raise FormaRunnerError
    stats, warnings = data.get("stats"), data.get("warnings")
    elapsed_ms, forma_version = data.get("elapsed_ms"), data.get("forma_version")
    if (
        not isinstance(stats, dict)
        or not isinstance(warnings, list)
        or not all(isinstance(warning, str) for warning in warnings)
        or not is_non_negative_int(elapsed_ms)
        or not isinstance(forma_version, str)
        or not 1 <= len(forma_version) <= MODEL3D_FORMA_VERSION_MAX_LENGTH
    ):
        raise FormaRunnerError
    vertex_count, face_count = stats.get("vertex_count"), stats.get("face_count")
    components, watertight = stats.get("components"), stats.get("watertight")
    if (
        not is_non_negative_int(vertex_count)
        or not is_non_negative_int(face_count)
        or not is_non_negative_int(components)
        or not isinstance(watertight, bool)
    ):
        raise FormaRunnerError
    return FormaEvalResult(
        glb=decode_base64(data.get("glb"), FormaRunnerError),
        preview_png=decode_base64(data.get("preview_png"), FormaRunnerError),
        size=_parse_size(stats.get("size")),
        vertex_count=vertex_count,
        face_count=face_count,
        components=components,
        watertight=watertight,
        warnings=warnings[:MAX_WARNINGS],
        elapsed_ms=elapsed_ms,
        forma_version=forma_version,
    )
