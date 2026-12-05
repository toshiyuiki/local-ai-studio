"""効果音のワークフローの組み立て（app/services/sound_workflow.py）のテスト。

27_api_sound.md の「4.」。
"""

from dataclasses import replace

from app.services.sound_workflow import (
    CONDITIONING_NODE_ID,
    LATENT_NODE_ID,
    PREVIEW_NODE_ID,
    TRIM_NODE_ID,
    SoundWorkflowParams,
    build_sound_workflow,
)

PARAMS = SoundWorkflowParams(
    model="stable-audio-open-1.0.safetensors",
    text_encoder="t5-base.safetensors",
    prompt="three knocks on a wooden door",
    negative_prompt="noise",
    seconds=3.0,
    steps=25,
    seed=42,
)


def test_build_sound_workflow() -> None:
    """ComfyUI の手本と同じノード・つなぎ方・固定の値で組み立てる。

    長さはモデルに伝え、最後に長さの分だけ残す。
    """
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
        "9": {
            "class_type": "ConditioningStableAudio",
            "inputs": {
                "positive": ["3", 0],
                "negative": ["4", 0],
                "seconds_start": 0.0,
                "seconds_total": 3.0,
            },
        },
        "5": {"class_type": "EmptyLatentAudio", "inputs": {"seconds": 3.0, "batch_size": 1}},
        "6": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["1", 0],
                "positive": ["9", 0],
                "negative": ["9", 1],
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
        "10": {
            "class_type": "TrimAudioDuration",
            "inputs": {"audio": ["7", 0], "start_index": 0.0, "duration": 3.0},
        },
        "8": {"class_type": "PreviewAudio", "inputs": {"audio": ["10", 0]}},
    }


def test_preview_node_outputs_audio() -> None:
    """作業者が音を取り出すノードは PreviewAudio。"""
    assert build_sound_workflow(PARAMS)[PREVIEW_NODE_ID]["class_type"] == "PreviewAudio"


def test_shorter_than_one_second() -> None:
    """1 秒より短い音は、1 秒で作り（EmptyLatentAudio の下限）、長さを伝えて、長さの分だけ残す。"""
    workflow = build_sound_workflow(replace(PARAMS, seconds=0.5))

    assert workflow[LATENT_NODE_ID]["inputs"]["seconds"] == 1.0
    assert workflow[CONDITIONING_NODE_ID]["inputs"]["seconds_total"] == 0.5
    assert workflow[TRIM_NODE_ID]["inputs"]["duration"] == 0.5


def test_decimal_seconds_longer_than_one_second() -> None:
    """1 秒以上の小数の長さは、そのままの長さで作る。"""
    workflow = build_sound_workflow(replace(PARAMS, seconds=2.5))

    assert workflow[LATENT_NODE_ID]["inputs"]["seconds"] == 2.5
    assert workflow[CONDITIONING_NODE_ID]["inputs"]["seconds_total"] == 2.5
    assert workflow[TRIM_NODE_ID]["inputs"]["duration"] == 2.5
