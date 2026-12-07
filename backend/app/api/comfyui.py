"""API から ComfyUI を呼ぶときの共通の処理（08_backend_additions.md の「4.」）。"""

from collections.abc import Awaitable, Callable

from sqlalchemy.orm import Session

from app.api.errors import COMFYUI_UNAVAILABLE_DETAIL
from app.api.external_service import call_service_or_503
from app.core.config import get_settings
from app.services.comfyui import ComfyUIClient, ComfyUIUnavailableError


async def list_image_checkpoints(comfyui: ComfyUIClient) -> list[str]:
    """ComfyUI にある画像生成モデルのファイル名（名前の順）。

    効果音のモデル（SOUND_MODEL）も checkpoints に置くため、そのファイル名を除く
    （画像生成モデルとして一覧に出さず、許可もできないようにする。27_api_sound.md の「2.」）。
    エラーは ComfyUIClient.list_checkpoints と同じ。
    """
    sound_model = get_settings().sound_model
    return [name for name in await comfyui.list_checkpoints() if name != sound_model]


async def call_comfyui_or_503[T](call: Callable[[], Awaitable[T]], db: Session) -> T:
    """ComfyUI を呼んだ結果を返す。接続できない・エラーのときは 503。

    呼ぶ前にトランザクションを終える（call_service_or_503。08_backend_additions.md の「2.」）。
    """
    return await call_service_or_503(
        call, db, detail=COMFYUI_UNAVAILABLE_DETAIL, unavailable=ComfyUIUnavailableError
    )
