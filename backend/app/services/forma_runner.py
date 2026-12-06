"""forma-runner の呼び出し（26_api_model3d.md の「2.」）。

API には get_forma_runner_client（app/api/deps.py）で渡す。テストでは偽物に差し替える。
"""

import base64
import binascii
import math
from dataclasses import dataclass
from typing import Any

import httpx2

from app.models.model3d import MODEL3D_FORMA_VERSION_MAX_LENGTH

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
            code, message = _read_error_detail(response)
            if code not in SCRIPT_ERROR_CODES:
                raise FormaRunnerError
            raise FormaScriptError(code, message)
        return _parse_eval_result(_read_json(response))

    async def convert_to_stl(self, glb: bytes) -> bytes:
        """GLB をバイナリの STL にする（POST /convert）。

        - 接続できない・タイムアウトは FormaRunnerUnavailableError
        - 400（GLB として読めない invalid_glb、時間切れの timeout、異常終了の crashed）・
          想定しない応答は FormaRunnerError（保存した GLB なので、どれも起きないはず）
        """
        response = await self._request(
            "POST", "/convert", json={"glb": base64.b64encode(glb).decode("ascii"), "format": "stl"}
        )
        data = _read_json(response)
        if not isinstance(data, dict):
            raise FormaRunnerError
        return _decode_base64(data.get("data"))

    async def guide(self) -> str:
        """LLM 用の説明（GET /guide）。"""
        response = await self._request("GET", "/guide")
        _raise_for_status(response)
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


def _raise_for_status(response: httpx2.Response) -> None:
    """エラーの応答（200 番台以外）なら FormaRunnerError。"""
    try:
        response.raise_for_status()
    except httpx2.HTTPError as error:
        raise FormaRunnerError from error


def _read_json(response: httpx2.Response) -> Any:
    """成功の応答の JSON を読む。エラーの応答・JSON でないときは FormaRunnerError。"""
    _raise_for_status(response)
    try:
        return response.json()
    except ValueError as error:
        raise FormaRunnerError from error


def _read_error_detail(response: httpx2.Response) -> tuple[str, str]:
    """400 の応答の detail（{"code", "message"}）を読む。形が違えば FormaRunnerError。"""
    try:
        detail = response.json().get("detail")
    except (ValueError, AttributeError) as error:
        raise FormaRunnerError from error
    if not isinstance(detail, dict):
        raise FormaRunnerError
    code, message = detail.get("code"), detail.get("message")
    if not isinstance(code, str) or not isinstance(message, str):
        raise FormaRunnerError
    return code, message


def _decode_base64(value: Any) -> bytes:
    """base64 の文字列を戻す。文字列でない・正しくない・空なら FormaRunnerError。"""
    if not isinstance(value, str):
        raise FormaRunnerError
    try:
        data = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError) as error:
        raise FormaRunnerError from error
    if not data:
        raise FormaRunnerError
    return data


def _is_count(value: Any) -> bool:
    """0 以上の整数か（bool は除く）。"""
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def _parse_size(value: Any) -> tuple[float, float, float]:
    """外形の寸法（3 つの 0 以上の有限の数）を読む。"""
    if not isinstance(value, list) or len(value) != 3:
        raise FormaRunnerError
    numbers: list[float] = []
    for item in value:
        if isinstance(item, bool) or not isinstance(item, int | float):
            raise FormaRunnerError
        number = float(item)
        if not math.isfinite(number) or number < 0:
            raise FormaRunnerError
        numbers.append(number)
    return numbers[0], numbers[1], numbers[2]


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
        or not _is_count(elapsed_ms)
        or not isinstance(forma_version, str)
        or not 1 <= len(forma_version) <= MODEL3D_FORMA_VERSION_MAX_LENGTH
    ):
        raise FormaRunnerError
    vertex_count, face_count = stats.get("vertex_count"), stats.get("face_count")
    components, watertight = stats.get("components"), stats.get("watertight")
    if (
        not _is_count(vertex_count)
        or not _is_count(face_count)
        or not _is_count(components)
        or not isinstance(watertight, bool)
    ):
        raise FormaRunnerError
    return FormaEvalResult(
        glb=_decode_base64(data.get("glb")),
        preview_png=_decode_base64(data.get("preview_png")),
        size=_parse_size(stats.get("size")),
        vertex_count=vertex_count,
        face_count=face_count,
        components=components,
        watertight=watertight,
        warnings=warnings[:MAX_WARNINGS],
        elapsed_ms=elapsed_ms,
        forma_version=forma_version,
    )
