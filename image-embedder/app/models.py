"""モデルの読み込みと特徴の計算（CLIP・DINOv2）。

計算は 2026-11-24 の試しのスクリプト（similarity_trial.py の Embedder）と同じにする。
スクリプトは手元の data/similarity-trial/ に置いたもので、Git には含めない
（25_api_image_search.md の「1.」）。
CLIP は get_image_features の結果、DINOv2 は last_hidden_state の先頭（CLS）。
どちらも長さ 1 に正規化する（08_backend_additions.md の「5.」）。
"""

from dataclasses import dataclass
from typing import Protocol

from PIL import Image

from app.config import Settings


@dataclass(frozen=True)
class Embeddings:
    # 同じキャラの検索の特徴（CLIP、512 次元）
    character: list[float]
    # 類似画像の検索の特徴（DINOv2、768 次元）
    similar: list[float]


class Embedder(Protocol):
    """特徴を作るもの。テストでは偽物に差し替える。"""

    # {"character": モデル名, "similar": モデル名}
    models: dict[str, str]

    def embed(self, image: Image.Image) -> Embeddings: ...


class ModelEmbedder:
    """CLIP と DINOv2 を読み込み、画像の特徴を作る。

    モデルは作ったときに読み込む（HF_HUB_OFFLINE=1 のため、取得済みでなければ失敗する）。
    """

    def __init__(self, settings: Settings) -> None:
        # 重いライブラリは、使うときだけ読み込む（テストでモデルを読み込まずに済むようにする）
        import torch
        from transformers import AutoImageProcessor, AutoModel

        self._torch = torch
        torch.set_num_threads(settings.torch_num_threads)

        self.models = {"character": settings.character_model, "similar": settings.similar_model}
        self._character_processor = AutoImageProcessor.from_pretrained(
            settings.character_model, revision=settings.character_model_revision
        )
        self._character_model = AutoModel.from_pretrained(
            settings.character_model, revision=settings.character_model_revision
        ).eval()
        self._similar_processor = AutoImageProcessor.from_pretrained(
            settings.similar_model, revision=settings.similar_model_revision
        )
        self._similar_model = AutoModel.from_pretrained(
            settings.similar_model, revision=settings.similar_model_revision
        ).eval()
        # 1 回計算しておく。重みのファイルの読み込みなどで最初の計算だけが遅い
        # （Windows のフォルダから読むと 30 秒ほど）ため、最初の要求を待たせないようにする
        self.embed(Image.new("RGB", (224, 224), (255, 255, 255)))

    def embed(self, image: Image.Image) -> Embeddings:
        torch = self._torch
        with torch.no_grad():
            # CLIP：画像の部分だけを使う
            inputs = self._character_processor(images=image, return_tensors="pt")
            features = self._character_model.get_image_features(pixel_values=inputs["pixel_values"])
            if not isinstance(features, torch.Tensor):  # 版によっては出力のオブジェクトになる
                features = features.pooler_output
            character = features[0]

            # DINOv2：最後の層の先頭（CLS）
            inputs = self._similar_processor(images=image, return_tensors="pt")
            similar = self._similar_model(**inputs).last_hidden_state[0][0]

            normalize = torch.nn.functional.normalize
            return Embeddings(
                character=normalize(character, dim=0).tolist(),
                similar=normalize(similar, dim=0).tolist(),
            )
