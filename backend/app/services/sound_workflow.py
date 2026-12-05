"""効果音の ComfyUI のワークフロー（API 形式）の組み立て
（27_api_sound.md の「4.」の「ワークフロー」）。

DB・ComfyUI に依存しない関数にし、単体でテストする。
音は PreviewAudio で ComfyUI の一時フォルダ（type が temp）に FLAC で出し、作業者が取り出す。
"""

from dataclasses import dataclass
from typing import Any

# サンプラー・スケジューラー・CFG は固定する（ComfyUI の手本のワークフローの値。
# 手本の dpmpp_3m_sde_gpu は、CPU でも同じ結果になる dpmpp_3m_sde にする）
SOUND_SAMPLER = "dpmpp_3m_sde"
SOUND_SCHEDULER = "exponential"
SOUND_CFG = 5.0
# 文章の読み取りのモデルの種類（CLIPLoader の type）
SOUND_TEXT_ENCODER_TYPE = "stable_audio"

# ノードの ID
CHECKPOINT_NODE_ID = "1"
TEXT_ENCODER_NODE_ID = "2"
POSITIVE_NODE_ID = "3"
NEGATIVE_NODE_ID = "4"
LATENT_NODE_ID = "5"
SAMPLER_NODE_ID = "6"
DECODE_NODE_ID = "7"
# 音を出すノード（作業者は、このノードの出力の音を取り出す）
PREVIEW_NODE_ID = "8"

# ノードの出力の番号（CheckpointLoaderSimple は MODEL・CLIP・VAE）
_MODEL_OUTPUT = 0
_VAE_OUTPUT = 2


@dataclass(frozen=True)
class SoundWorkflowParams:
    """ワークフローを組み立てるための、効果音の生成の設定。"""

    # モデルのファイル名（SOUND_MODEL）と、文章の読み取りのモデルのファイル名（SOUND_TEXT_ENCODER）
    model: str
    text_encoder: str
    prompt: str
    negative_prompt: str
    seconds: int
    steps: int
    seed: int


def build_sound_workflow(params: SoundWorkflowParams) -> dict[str, Any]:
    """ComfyUI の POST /prompt に送るワークフロー（API 形式）を組み立てる。

    CheckpointLoaderSimple・CLIPLoader → CLIPTextEncode（2つ。CLIPLoader の出力を使う）
    → KSampler（EmptyLatentAudio から）→ VAEDecodeAudio → PreviewAudio の順につなぐ。
    """
    return {
        CHECKPOINT_NODE_ID: {
            "class_type": "CheckpointLoaderSimple",
            "inputs": {"ckpt_name": params.model},
        },
        TEXT_ENCODER_NODE_ID: {
            "class_type": "CLIPLoader",
            "inputs": {
                "clip_name": params.text_encoder,
                "type": SOUND_TEXT_ENCODER_TYPE,
                "device": "default",
            },
        },
        POSITIVE_NODE_ID: {
            "class_type": "CLIPTextEncode",
            "inputs": {"text": params.prompt, "clip": [TEXT_ENCODER_NODE_ID, 0]},
        },
        NEGATIVE_NODE_ID: {
            "class_type": "CLIPTextEncode",
            "inputs": {"text": params.negative_prompt, "clip": [TEXT_ENCODER_NODE_ID, 0]},
        },
        LATENT_NODE_ID: {
            "class_type": "EmptyLatentAudio",
            "inputs": {"seconds": params.seconds, "batch_size": 1},
        },
        SAMPLER_NODE_ID: {
            "class_type": "KSampler",
            "inputs": {
                "model": [CHECKPOINT_NODE_ID, _MODEL_OUTPUT],
                "positive": [POSITIVE_NODE_ID, 0],
                "negative": [NEGATIVE_NODE_ID, 0],
                "latent_image": [LATENT_NODE_ID, 0],
                "seed": params.seed,
                "steps": params.steps,
                "cfg": SOUND_CFG,
                "sampler_name": SOUND_SAMPLER,
                "scheduler": SOUND_SCHEDULER,
                "denoise": 1.0,
            },
        },
        DECODE_NODE_ID: {
            "class_type": "VAEDecodeAudio",
            "inputs": {
                "samples": [SAMPLER_NODE_ID, 0],
                "vae": [CHECKPOINT_NODE_ID, _VAE_OUTPUT],
            },
        },
        PREVIEW_NODE_ID: {
            "class_type": "PreviewAudio",
            "inputs": {"audio": [DECODE_NODE_ID, 0]},
        },
    }
