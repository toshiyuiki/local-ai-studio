"""ComfyUI の呼び出し（23_api_image.md の「2.」）。

API には get_comfyui_client（app/api/deps.py）で渡す。テストでは偽物に差し替える。
生成の作業者（app/services/image_worker.py・sound_worker.py）も、このクライアントで ComfyUI を呼ぶ。
効果音（27_api_sound.md の「2.」）では、文章の読み取りのモデルの一覧と、音の取り出しを使う。
"""

from dataclasses import dataclass, field
from typing import Any

import httpx2

from app.models.generation import COMFYUI_PROMPT_ID_MAX_LENGTH
from app.services.http_service import map_send_errors, parse_json

# 接続は 5 秒、読み込みは 30 秒（どの呼び出しもすぐ返るため。
# 生成を待つのは、作業者の確認の繰り返しで行う）
COMFYUI_TIMEOUT = httpx2.Timeout(30.0, connect=5.0)

# POST /prompt に付ける client_id。進捗の WebSocket は使わないため、固定の値にする
COMFYUI_CLIENT_ID = "local-ai-studio-backend"


class ComfyUIUnavailableError(Exception):
    """ComfyUI に接続できない・タイムアウト（一覧では、エラーの応答・想定しない形の応答も）。"""


class ComfyUIError(Exception):
    """ComfyUI がエラーの応答を返した・想定しない形の応答（一覧以外の呼び出し）。

    生成の依頼でワークフローが受け付けられなかった（400）ときも、これにする。
    """


@dataclass(frozen=True)
class ComfyUIImage:
    """ComfyUI が出力したファイル（画像・音）の場所（GET /view で取り出すときに使う）。"""

    filename: str
    subfolder: str
    type: str


@dataclass(frozen=True)
class ComfyUIPromptResult:
    """終わった生成の結果（GET /history/{prompt_id} の1件）。"""

    # 生成が成功したか（status の status_str が success で、completed が true）
    succeeded: bool
    # ノードの ID ごとの、出力した画像（画像を出力しないノードは含めない）
    images: dict[str, list[ComfyUIImage]]
    # ノードの ID ごとの、出力した音（PreviewAudio の出力の audio。音を出力しないノードは含めない）
    audio: dict[str, list[ComfyUIImage]] = field(default_factory=dict)


def create_http_client(base_url: str) -> httpx2.AsyncClient:
    """ComfyUI を呼ぶ HTTP クライアントを作る（起動時に1つ作り、終了時に閉じる）。"""
    return httpx2.AsyncClient(base_url=base_url, timeout=COMFYUI_TIMEOUT)


class ComfyUIClient:
    """ComfyUI の API を呼ぶ。

    一覧以外の呼び出しでは、接続できない・タイムアウトは ComfyUIUnavailableError、
    エラーの応答・想定しない形の応答は ComfyUIError にする。
    """

    def __init__(self, http: httpx2.AsyncClient) -> None:
        self._http = http

    async def list_checkpoints(self) -> list[str]:
        """ComfyUI にある画像生成モデル（チェックポイント）のファイル名を、名前の順に返す。

        接続できない・タイムアウト・エラーの応答・想定しない形の応答は ComfyUIUnavailableError。
        """
        return await self._list_models("checkpoints")

    async def list_loras(self) -> list[str]:
        """ComfyUI にある LoRA のファイル名を、名前の順に返す。

        エラーは list_checkpoints と同じ。
        """
        return await self._list_models("loras")

    async def list_text_encoders(self) -> list[str]:
        """ComfyUI にある文章の読み取りのモデル（効果音の T5）のファイル名を、名前の順に返す。

        エラーは list_checkpoints と同じ。
        """
        return await self._list_models("text_encoders")

    async def _list_models(self, folder: str) -> list[str]:
        """ComfyUI の GET /models/{folder}（ファイル名の配列）を読む。"""
        # 一覧は何でも ComfyUIUnavailableError（API では 503。23_api_image.md の「3.」）にするため、
        # 送信の例外を分ける map_send_errors（08 の「10.」）は使わない
        try:
            response = await self._http.get(f"/models/{folder}")
            response.raise_for_status()
            names = response.json()
        except (httpx2.HTTPError, ValueError) as error:
            raise ComfyUIUnavailableError from error
        if not isinstance(names, list) or not all(isinstance(name, str) for name in names):
            raise ComfyUIUnavailableError
        return sorted(set(names))

    async def queue_prompt(self, workflow: dict[str, Any]) -> str:
        """ワークフローを ComfyUI の待ちに入れ（POST /prompt）、prompt_id を返す。

        ワークフローが受け付けられなかった（400）ときも ComfyUIError。
        """
        data = await self._request_json(
            "POST", "/prompt", json={"prompt": workflow, "client_id": COMFYUI_CLIENT_ID}
        )
        prompt_id = data.get("prompt_id") if isinstance(data, dict) else None
        if (
            not isinstance(prompt_id, str)
            or not prompt_id
            or len(prompt_id) > COMFYUI_PROMPT_ID_MAX_LENGTH
        ):
            raise ComfyUIError
        return prompt_id

    async def get_history(self, prompt_id: str) -> ComfyUIPromptResult | None:
        """生成の結果を確かめる（GET /history/{prompt_id}）。まだ終わっていなければ None。"""
        data = await self._request_json("GET", f"/history/{prompt_id}")
        if not isinstance(data, dict):
            raise ComfyUIError
        entry = data.get(prompt_id)
        if entry is None:
            # まだ終わっていない（空のオブジェクトが返る）
            return None
        return _parse_history_entry(entry)

    async def get_image(self, image: ComfyUIImage) -> bytes:
        """出力した画像のバイト列を取り出す（GET /view）。"""
        return await self._view(image)

    async def get_audio(self, audio: ComfyUIImage) -> bytes:
        """出力した音のバイト列を取り出す（GET /view。画像と同じ）。"""
        return await self._view(audio)

    async def _view(self, file: ComfyUIImage) -> bytes:
        """出力したファイルのバイト列を取り出す（GET /view）。"""
        response = await self._request(
            "GET",
            "/view",
            params={"filename": file.filename, "subfolder": file.subfolder, "type": file.type},
        )
        return response.content

    async def cancel(self, prompt_id: str) -> None:
        """生成を取り消す。

        POST /queue の delete で待ちから外し、POST /interrupt で実行中なら止める。
        /interrupt は実行中のものにしか効かないため、両方を送る。片方が失敗しても、
        もう片方は送ってから、最初のエラーを投げる。
        """
        first_error: Exception | None = None
        for path, body in (
            ("/queue", {"delete": [prompt_id]}),
            ("/interrupt", {"prompt_id": prompt_id}),
        ):
            try:
                await self._request("POST", path, json=body)
            except (ComfyUIUnavailableError, ComfyUIError) as error:
                first_error = first_error or error
        if first_error is not None:
            raise first_error

    async def delete_history(self, prompt_id: str) -> None:
        """ComfyUI の履歴から消す（POST /history の delete）。"""
        await self._request("POST", "/history", json={"delete": [prompt_id]})

    async def _request(self, method: str, path: str, **kwargs: Any) -> httpx2.Response:
        """ComfyUI を呼ぶ。

        接続できない・タイムアウトは ComfyUIUnavailableError、エラーの応答と、ほかの httpx2 の例外
        （応答の圧縮が壊れているなど。08_backend_additions.md の「9.」）は ComfyUIError。
        """
        # エラーの応答（raise_for_status の HTTPStatusError）も、中に入れて ComfyUIError にする
        with map_send_errors(ComfyUIUnavailableError, ComfyUIError):
            response = await self._http.request(method, path, **kwargs)
            response.raise_for_status()
        return response

    async def _request_json(self, method: str, path: str, **kwargs: Any) -> Any:
        """ComfyUI を呼び、応答の JSON を返す。JSON でなければ ComfyUIError。"""
        return parse_json(await self._request(method, path, **kwargs), ComfyUIError)


def _parse_history_entry(entry: Any) -> ComfyUIPromptResult:
    """GET /history の1件（{"status": {...}, "outputs": {...}}）を読む。"""
    if not isinstance(entry, dict):
        raise ComfyUIError
    status = entry.get("status")
    outputs = entry.get("outputs", {})
    if not isinstance(status, dict) or not isinstance(outputs, dict):
        raise ComfyUIError
    succeeded = status.get("status_str") == "success" and status.get("completed") is True
    return ComfyUIPromptResult(
        succeeded=succeeded,
        images=_parse_outputs(outputs, "images"),
        audio=_parse_outputs(outputs, "audio"),
    )


def _parse_outputs(outputs: dict[Any, Any], key: str) -> dict[str, list[ComfyUIImage]]:
    """ノードごとの出力から、key（images・audio）のファイルの一覧を読む。"""
    files: dict[str, list[ComfyUIImage]] = {}
    for node_id, output in outputs.items():
        if not isinstance(output, dict) or key not in output:
            continue
        node_files = output[key]
        if not isinstance(node_files, list):
            raise ComfyUIError
        files[node_id] = [_parse_image(item) for item in node_files]
    return files


def _parse_image(item: Any) -> ComfyUIImage:
    """出力のファイル（画像・音）の1件を読む。

    {"filename": ..., "subfolder": ..., "type": ...} の形。
    """
    if not isinstance(item, dict):
        raise ComfyUIError
    filename = item.get("filename")
    subfolder = item.get("subfolder", "")
    image_type = item.get("type")
    if (
        not isinstance(filename, str)
        or not isinstance(subfolder, str)
        or not isinstance(image_type, str)
    ):
        raise ComfyUIError
    return ComfyUIImage(filename=filename, subfolder=subfolder, type=image_type)
