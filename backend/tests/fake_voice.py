"""テストで使う、voice の偽物（28_api_voice.md の「9.」）。

API のテストでは、app.dependency_overrides で get_voice_client をこの偽物に差し替える。
作業者のテストでは、process_next_voice_generation に直接渡す。
"""

from app.services.voice_client import (
    VoiceEntry,
    VoiceServiceError,
    VoiceSynthesizeError,
    VoiceSynthesizeParams,
    VoiceSynthesizeResult,
    VoiceTimeoutError,
    VoiceUnavailableError,
)

# 偽物が返す FLAC（先頭だけ本物の形）
FAKE_VOICE_FLAC = b"fLaC" + b"fake-voice"
STYLES = ["Neutral", "Angry", "Happy", "Sad"]


class FakeVoiceClient:
    """VoiceClient の偽物。送られた値を記録する。"""

    def __init__(self) -> None:
        # 返す声の一覧（テストで変えられる）
        self.voices: list[VoiceEntry] = [
            VoiceEntry(name="jvnv-F1-jp", styles=list(STYLES)),
            VoiceEntry(name="jvnv-M1-jp", styles=["Neutral"]),
        ]
        # 返す音の長さ（秒）
        self.duration_sec = 4.24
        # True にすると、接続できないときと同じく VoiceUnavailableError を投げる
        self.unavailable = False
        # True にすると、想定しない応答のときと同じく VoiceServiceError を投げる
        self.broken = False
        # True にすると、synthesize で時間切れ（VoiceTimeoutError）を投げる
        self.timeout = False
        # 指定すると、synthesize でこの code の VoiceSynthesizeError を投げる
        self.synthesize_error: tuple[str, str] | None = None
        # synthesize の中で呼ぶ処理（生成中の取り消しなどを確かめるため）
        self.on_synthesize: object = None
        # 送られた値
        self.synthesized: list[VoiceSynthesizeParams] = []
        self.list_calls = 0

    def _check(self) -> None:
        if self.unavailable:
            raise VoiceUnavailableError
        if self.broken:
            raise VoiceServiceError

    async def list_voices(self) -> list[VoiceEntry]:
        self.list_calls += 1
        self._check()
        return list(self.voices)

    async def synthesize(self, params: VoiceSynthesizeParams) -> VoiceSynthesizeResult:
        self.synthesized.append(params)
        if callable(self.on_synthesize):
            self.on_synthesize()
        self._check()
        if self.timeout:
            raise VoiceTimeoutError
        if self.synthesize_error is not None:
            raise VoiceSynthesizeError(*self.synthesize_error)
        return VoiceSynthesizeResult(audio=FAKE_VOICE_FLAC, duration_sec=self.duration_sec)
