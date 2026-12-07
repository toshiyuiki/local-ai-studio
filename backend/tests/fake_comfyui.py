"""テストで使う、ComfyUI の偽物（23_api_image.md の「9.」）。

API のテストでは、app.dependency_overrides で get_comfyui_client をこの偽物に差し替える。
生成の作業者のテストでは、process_next_generation にこの偽物を直接渡す。
"""

from collections.abc import Callable
from typing import Any, Literal

from app.services.comfyui import (
    ComfyUIError,
    ComfyUIImage,
    ComfyUIPromptResult,
    ComfyUIUnavailableError,
)
from app.services.image_workflow import LATENT_NODE_ID, PREVIEW_NODE_ID
from app.services.sound_workflow import PREVIEW_NODE_ID as SOUND_PREVIEW_NODE_ID

# 偽物が返す PNG の先頭（PNG のシグネチャ）
FAKE_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def fake_image_bytes(prompt_id: str, index: int) -> bytes:
    """偽物が、生成の index 枚目の画像として返すバイト列（生成・画像ごとに違う値）。"""
    return FAKE_PNG_SIGNATURE + f"{prompt_id}:{index}".encode()


# 偽物が返す FLAC の先頭（FLAC のシグネチャ）
FAKE_FLAC_SIGNATURE = b"fLaC"


def fake_audio_bytes(prompt_id: str) -> bytes:
    """偽物が、効果音の生成の音として返すバイト列（生成ごとに違う値）。"""
    return FAKE_FLAC_SIGNATURE + prompt_id.encode()


# 生成の動き（画像生成・効果音で共通）：
# - success：結果を返し、枚数（batch_size）の画像を返す（効果音のワークフローなら音を 1 つ返す）
# - error：ComfyUI の実行のエラー（status_str が error）の結果を返す
# - never：いつまでも終わらない（履歴が空のまま）
GenerationBehavior = Literal["success", "error", "never"]


class FakeComfyUIClient:
    """ComfyUIClient の偽物。

    返すモデル・LoRA、接続できない状態、生成の動き（成功・エラー・終わらない）を選べる。
    呼ばれた内容を記録する。
    """

    def __init__(self) -> None:
        self.checkpoints: list[str] = []
        self.loras: list[str] = []
        self.text_encoders: list[str] = []
        # True にすると、どの呼び出しも ComfyUI に接続できないときと同じく
        # ComfyUIUnavailableError を投げる
        self.unavailable = False
        # 生成の動き
        self.generation: GenerationBehavior = "success"
        # 指定すると、生成の依頼（queue_prompt）でこの例外を投げる（/prompt の 400 など）
        self.prompt_error: Exception | None = None
        # 指定すると、生成の依頼・結果の確認のときに呼ぶ（途中で取り消すなど、DB を変えるため）
        self.on_queue: Callable[[], None] | None = None
        self.on_history: Callable[[], None] | None = None
        # 一覧を呼んだ回数（ComfyUI を呼ばないことを確かめるため）
        self.list_calls = 0
        # 依頼したワークフロー（prompt_id ごと。依頼した順）
        self.queued: dict[str, dict[str, Any]] = {}
        self.history_calls: list[str] = []
        self.image_requests: list[ComfyUIImage] = []
        self.audio_requests: list[ComfyUIImage] = []
        self.canceled: list[str] = []
        self.deleted_histories: list[str] = []

    async def list_checkpoints(self) -> list[str]:
        return self._list(self.checkpoints)

    async def list_loras(self) -> list[str]:
        return self._list(self.loras)

    async def list_text_encoders(self) -> list[str]:
        return self._list(self.text_encoders)

    def _list(self, names: list[str]) -> list[str]:
        self.list_calls += 1
        self._check_available()
        return sorted(names)

    async def queue_prompt(self, workflow: dict[str, Any]) -> str:
        self._check_available()
        if self.prompt_error is not None:
            raise self.prompt_error
        prompt_id = f"prompt-{len(self.queued) + 1}"
        self.queued[prompt_id] = workflow
        if self.on_queue is not None:
            self.on_queue()
        return prompt_id

    async def get_history(self, prompt_id: str) -> ComfyUIPromptResult | None:
        self.history_calls.append(prompt_id)
        self._check_available()
        if self.on_history is not None:
            self.on_history()
        if prompt_id not in self.queued:
            raise ComfyUIError
        if self.generation == "never":
            return None
        if self.generation == "error":
            return ComfyUIPromptResult(succeeded=False, images={})
        workflow = self.queued[prompt_id]
        if workflow.get(SOUND_PREVIEW_NODE_ID, {}).get("class_type") == "PreviewAudio":
            audio = ComfyUIImage(filename=f"{prompt_id}.flac", subfolder="", type="temp")
            return ComfyUIPromptResult(
                succeeded=True, images={}, audio={SOUND_PREVIEW_NODE_ID: [audio]}
            )
        batch_size = self.queued[prompt_id][LATENT_NODE_ID]["inputs"]["batch_size"]
        images = [
            ComfyUIImage(filename=f"{prompt_id}_{index}.png", subfolder="", type="temp")
            for index in range(batch_size)
        ]
        return ComfyUIPromptResult(succeeded=True, images={PREVIEW_NODE_ID: images})

    async def get_image(self, image: ComfyUIImage) -> bytes:
        self.image_requests.append(image)
        self._check_available()
        prompt_id, index = image.filename.removesuffix(".png").rsplit("_", 1)
        return fake_image_bytes(prompt_id, int(index))

    async def get_audio(self, audio: ComfyUIImage) -> bytes:
        self.audio_requests.append(audio)
        self._check_available()
        return fake_audio_bytes(audio.filename.removesuffix(".flac"))

    async def cancel(self, prompt_id: str) -> None:
        self.canceled.append(prompt_id)
        self._check_available()

    async def delete_history(self, prompt_id: str) -> None:
        self.deleted_histories.append(prompt_id)
        self._check_available()

    def _check_available(self) -> None:
        if self.unavailable:
            raise ComfyUIUnavailableError
