"""voice の呼び出し（28_api_voice.md の「2.」）。

API には get_voice_client（app/api/deps.py）で渡す。テストでは偽物に差し替える。
ボイスの作業者（app/services/voice_worker.py）も、このクライアントで voice を呼ぶ。
"""

import base64
import binascii
import math
from dataclasses import dataclass
from typing import Any

import httpx2

# 接続は 5 秒。読み込みは、声の一覧が 10 秒、声の生成が 600 秒
# （300 文字・速さ 0.5 で音が約 2 分、最初の 1 本は読み込みが加わるため。28_api_voice.md の「2.」）
VOICE_TIMEOUT = httpx2.Timeout(10.0, connect=5.0)
VOICE_SYNTHESIZE_TIMEOUT = httpx2.Timeout(600.0, connect=5.0)

# POST /synthesize が 400 で返す code（28_api_voice.md の「2.」）
SYNTHESIZE_ERROR_CODES = frozenset(
    {"bert_not_found", "voice_not_found", "style_not_found", "synthesis_failed"}
)


class VoiceUnavailableError(Exception):
    """voice に接続できない（接続のタイムアウトを含む）。"""


class VoiceTimeoutError(Exception):
    """voice に接続できたが、時間内に応答がなかった。"""


class VoiceServiceError(Exception):
    """voice がほかのエラーの応答を返した・想定しない形の応答。"""


class VoiceSynthesizeError(Exception):
    """声を作れなかった（POST /synthesize の 400）。"""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(f"{code}: {message}")
        # bert_not_found・voice_not_found・style_not_found・synthesis_failed
        self.code = code
        self.message = message


@dataclass(frozen=True)
class VoiceEntry:
    """使える声（GET /voices の 1 件）。"""

    name: str
    styles: list[str]


@dataclass(frozen=True)
class VoiceSynthesizeParams:
    """POST /synthesize に送る値。"""

    text: str
    voice: str
    style: str
    speed: float
    style_weight: float
    pitch: float


@dataclass(frozen=True)
class VoiceSynthesizeResult:
    """POST /synthesize の結果。"""

    # FLAC のバイト列
    audio: bytes
    # 音の長さ（秒）
    duration_sec: float


def create_http_client(base_url: str) -> httpx2.AsyncClient:
    """voice を呼ぶ HTTP クライアントを作る（起動時に1つ作り、終了時に閉じる）。"""
    return httpx2.AsyncClient(base_url=base_url, timeout=VOICE_TIMEOUT)


class VoiceClient:
    """voice の API を呼ぶ。"""

    def __init__(self, http: httpx2.AsyncClient) -> None:
        self._http = http

    async def list_voices(self) -> list[VoiceEntry]:
        """声の一覧（GET /voices）。

        - 接続できない・タイムアウトは VoiceUnavailableError
        - エラーの応答・想定しない形の応答・ほかの httpx2 の例外は VoiceServiceError
        """
        try:
            response = await self._request("GET", "/voices")
        except VoiceTimeoutError as error:
            # 一覧は 10 秒で返るはずのため、利用者には接続できないときと同じに見せる
            raise VoiceUnavailableError from error
        return _parse_voices(_read_json(response))

    async def synthesize(self, params: VoiceSynthesizeParams) -> VoiceSynthesizeResult:
        """声を作る（POST /synthesize）。

        - 接続できないは VoiceUnavailableError、600 秒たっても応答がないは VoiceTimeoutError
        - 声を作れないとき（400）は VoiceSynthesizeError
        - ほかのエラーの応答・想定しない形の応答・ほかの httpx2 の例外は VoiceServiceError
        """
        body = {
            "text": params.text,
            "voice": params.voice,
            "style": params.style,
            "speed": params.speed,
            "style_weight": params.style_weight,
            "pitch": params.pitch,
        }
        response = await self._request(
            "POST", "/synthesize", json=body, timeout=VOICE_SYNTHESIZE_TIMEOUT
        )
        if response.status_code == httpx2.codes.BAD_REQUEST:
            code, message = _read_error_detail(response)
            if code not in SYNTHESIZE_ERROR_CODES:
                raise VoiceServiceError
            raise VoiceSynthesizeError(code, message)
        return _parse_synthesize_result(_read_json(response))

    async def _request(self, method: str, path: str, **kwargs: Any) -> httpx2.Response:
        """voice を呼ぶ。

        接続できないは VoiceUnavailableError、応答の待ちの時間切れは VoiceTimeoutError、
        ほかの httpx2 の例外（応答の圧縮が壊れているなど）は VoiceServiceError
        （04_backend_base.md の「17.」）。
        """
        try:
            return await self._http.request(method, path, **kwargs)
        except httpx2.ConnectTimeout as error:
            # 接続のタイムアウトは、接続できないときと同じにする
            raise VoiceUnavailableError from error
        except httpx2.TimeoutException as error:
            raise VoiceTimeoutError from error
        except httpx2.TransportError as error:
            raise VoiceUnavailableError from error
        except httpx2.HTTPError as error:
            raise VoiceServiceError from error


def _read_json(response: httpx2.Response) -> Any:
    """成功の応答の JSON を読む。エラーの応答・JSON でないときは VoiceServiceError。"""
    try:
        response.raise_for_status()
        return response.json()
    except (httpx2.HTTPError, ValueError) as error:
        raise VoiceServiceError from error


def _read_error_detail(response: httpx2.Response) -> tuple[str, str]:
    """400 の応答の detail（{"code", "message"}）を読む。形が違えば VoiceServiceError。"""
    try:
        detail = response.json().get("detail")
    except (ValueError, AttributeError) as error:
        raise VoiceServiceError from error
    if not isinstance(detail, dict):
        raise VoiceServiceError
    code, message = detail.get("code"), detail.get("message")
    if not isinstance(code, str) or not isinstance(message, str):
        raise VoiceServiceError
    return code, message


def _parse_voices(data: Any) -> list[VoiceEntry]:
    """GET /voices の応答（[{"name", "styles"}]）を読む。"""
    if not isinstance(data, list):
        raise VoiceServiceError
    voices: list[VoiceEntry] = []
    for item in data:
        if not isinstance(item, dict):
            raise VoiceServiceError
        name, styles = item.get("name"), item.get("styles")
        if (
            not isinstance(name, str)
            or not name
            or not isinstance(styles, list)
            or not all(isinstance(style, str) and style for style in styles)
        ):
            raise VoiceServiceError
        voices.append(VoiceEntry(name=name, styles=list(styles)))
    return voices


def _parse_synthesize_result(data: Any) -> VoiceSynthesizeResult:
    """POST /synthesize の応答（{"audio", "duration_sec", ...}）を読む。"""
    if not isinstance(data, dict):
        raise VoiceServiceError
    audio, duration = data.get("audio"), data.get("duration_sec")
    if not isinstance(audio, str):
        raise VoiceServiceError
    if isinstance(duration, bool) or not isinstance(duration, int | float):
        raise VoiceServiceError
    if not math.isfinite(duration) or duration < 0:
        raise VoiceServiceError
    try:
        decoded = base64.b64decode(audio, validate=True)
    except (binascii.Error, ValueError) as error:
        raise VoiceServiceError from error
    if not decoded:
        raise VoiceServiceError
    return VoiceSynthesizeResult(audio=decoded, duration_sec=float(duration))
