"""ComfyUI のワークフロー（API 形式）の組み立て（23_api_image.md の「5.」の「ワークフロー」）。

DB・ComfyUI に依存しない関数にし、単体でテストする。
画像は PreviewImage で ComfyUI の一時フォルダ（type が temp）に出し、作業者が取り出す。
"""

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from app.models.image import SAMPLER_EULER, SAMPLER_LCM

# サンプラーごとのスケジューラー（lcm は sgm_uniform、euler は normal）
SCHEDULERS = {SAMPLER_LCM: "sgm_uniform", SAMPLER_EULER: "normal"}

# ノードの ID。LoRA のノードは LORA_NODE_ID_START から、選んだ順に番号を振る
CHECKPOINT_NODE_ID = "1"
POSITIVE_NODE_ID = "2"
NEGATIVE_NODE_ID = "3"
LATENT_NODE_ID = "4"
SAMPLER_NODE_ID = "5"
DECODE_NODE_ID = "6"
# 画像を出すノード（作業者は、このノードの出力の画像を取り出す）
PREVIEW_NODE_ID = "7"
LORA_NODE_ID_START = 10

# ノードの出力の番号（CheckpointLoaderSimple は MODEL・CLIP・VAE、LoraLoader は MODEL・CLIP）
_MODEL_OUTPUT = 0
_CLIP_OUTPUT = 1
_VAE_OUTPUT = 2


@dataclass(frozen=True)
class WorkflowLora:
    """使う LoRA と強さ（strength_model と strength_clip の両方に入れる）。"""

    name: str
    strength: float


@dataclass(frozen=True)
class WorkflowParams:
    """ワークフローを組み立てるための、生成の設定。"""

    model: str
    prompt: str
    negative_prompt: str
    width: int
    height: int
    sampler: str
    steps: int
    cfg: float
    seed: int
    batch_size: int
    # 選んだ順
    loras: Sequence[WorkflowLora] = field(default_factory=tuple)


def build_workflow(params: WorkflowParams) -> dict[str, Any]:
    """ComfyUI の POST /prompt に送るワークフロー（API 形式）を組み立てる。

    CheckpointLoaderSimple → LoraLoader（LoRA の数だけ、選んだ順につなぐ）→ CLIPTextEncode（2つ）
    → KSampler（EmptyLatentImage から）→ VAEDecode → PreviewImage の順につなぐ。
    枚数が2枚以上のときは、1つのシードで batch_size の枚数をまとめて作る。
    """
    workflow: dict[str, Any] = {
        CHECKPOINT_NODE_ID: {
            "class_type": "CheckpointLoaderSimple",
            "inputs": {"ckpt_name": params.model},
        }
    }
    # モデルと CLIP は、LoRA を通すたびに、つなぐ元のノードが変わる
    model_source = clip_source = CHECKPOINT_NODE_ID
    for offset, lora in enumerate(params.loras):
        node_id = str(LORA_NODE_ID_START + offset)
        workflow[node_id] = {
            "class_type": "LoraLoader",
            "inputs": {
                "model": [model_source, _MODEL_OUTPUT],
                "clip": [clip_source, _CLIP_OUTPUT],
                "lora_name": lora.name,
                "strength_model": lora.strength,
                "strength_clip": lora.strength,
            },
        }
        model_source = clip_source = node_id

    workflow[POSITIVE_NODE_ID] = {
        "class_type": "CLIPTextEncode",
        "inputs": {"text": params.prompt, "clip": [clip_source, _CLIP_OUTPUT]},
    }
    workflow[NEGATIVE_NODE_ID] = {
        "class_type": "CLIPTextEncode",
        "inputs": {"text": params.negative_prompt, "clip": [clip_source, _CLIP_OUTPUT]},
    }
    workflow[LATENT_NODE_ID] = {
        "class_type": "EmptyLatentImage",
        "inputs": {
            "width": params.width,
            "height": params.height,
            "batch_size": params.batch_size,
        },
    }
    workflow[SAMPLER_NODE_ID] = {
        "class_type": "KSampler",
        "inputs": {
            "model": [model_source, _MODEL_OUTPUT],
            "positive": [POSITIVE_NODE_ID, 0],
            "negative": [NEGATIVE_NODE_ID, 0],
            "latent_image": [LATENT_NODE_ID, 0],
            "seed": params.seed,
            "steps": params.steps,
            "cfg": params.cfg,
            "sampler_name": params.sampler,
            "scheduler": SCHEDULERS[params.sampler],
            "denoise": 1.0,
        },
    }
    workflow[DECODE_NODE_ID] = {
        "class_type": "VAEDecode",
        "inputs": {
            "samples": [SAMPLER_NODE_ID, 0],
            "vae": [CHECKPOINT_NODE_ID, _VAE_OUTPUT],
        },
    }
    workflow[PREVIEW_NODE_ID] = {
        "class_type": "PreviewImage",
        "inputs": {"images": [DECODE_NODE_ID, 0]},
    }
    return workflow
