"""効果音のワークフローの組み立て（app/services/sound_workflow.py）のテスト。

27_api_sound.md の「4.」。
"""

from app.services.sound_workflow import (
    PREVIEW_NODE_ID,
    SoundWorkflowParams,
    build_sound_workflow,
)

PARAMS = SoundWorkflowParams(
    model="stable-audio-open-1.0.safetensors",
    text_encoder="t5-base.safetensors",
    prompt="three knocks on a wooden door",
    negative_prompt="noise",
    seconds=3,
    steps=25,
    seed=42,
)


def test_build_sound_workflow() -> None:
    """ComfyUI の手本と同じノード・つなぎ方・固定の値で組み立てる。"""
    assert build_sound_workflow(PARAMS) == {
        "1": {
            "class_type": "CheckpointLoaderSimple",
            "inputs": {"ckpt_name": "stable-audio-open-1.0.safetensors"},
        },
        "2": {
            "class_type": "CLIPLoader",
            "inputs": {
                "clip_name": "t5-base.safetensors",
                "type": "stable_audio",
                "device": "default",
            },
        },
        "3": {
            "class_type": "CLIPTextEncode",
            "inputs": {"text": "three knocks on a wooden door", "clip": ["2", 0]},
        },
        "4": {"class_type": "CLIPTextEncode", "inputs": {"text": "noise", "clip": ["2", 0]}},
        "5": {"class_type": "EmptyLatentAudio", "inputs": {"seconds": 3, "batch_size": 1}},
        "6": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["1", 0],
                "positive": ["3", 0],
                "negative": ["4", 0],
                "latent_image": ["5", 0],
                "seed": 42,
                "steps": 25,
                "cfg": 5.0,
                "sampler_name": "dpmpp_3m_sde",
                "scheduler": "exponential",
                "denoise": 1.0,
            },
        },
        "7": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["6", 0], "vae": ["1", 2]}},
        "8": {"class_type": "PreviewAudio", "inputs": {"audio": ["7", 0]}},
    }


def test_preview_node_outputs_audio() -> None:
    """作業者が音を取り出すノードは PreviewAudio。"""
    assert build_sound_workflow(PARAMS)[PREVIEW_NODE_ID]["class_type"] == "PreviewAudio"
