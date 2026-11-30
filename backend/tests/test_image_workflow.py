"""ワークフローの組み立て（app/services/image_workflow.py）のテスト。23_api_image.md の「5.」。"""

import pytest

from app.services.image_workflow import (
    PREVIEW_NODE_ID,
    WorkflowLora,
    WorkflowParams,
    build_workflow,
)

MODEL = "v1-5-pruned-emaonly-fp16.safetensors"


def _params(**overrides: object) -> WorkflowParams:
    values: dict[str, object] = {
        "model": MODEL,
        "prompt": "a cute cat",
        "negative_prompt": "blurry",
        "width": 512,
        "height": 768,
        "sampler": "lcm",
        "steps": 4,
        "cfg": 1.5,
        "seed": 42,
        "batch_size": 2,
        "loras": (),
    }
    values.update(overrides)
    return WorkflowParams(**values)  # type: ignore[arg-type]


def _nodes_of(workflow: dict, class_type: str) -> list[tuple[str, dict]]:
    return [
        (node_id, node) for node_id, node in workflow.items() if node["class_type"] == class_type
    ]


def _single(workflow: dict, class_type: str) -> tuple[str, dict]:
    nodes = _nodes_of(workflow, class_type)
    assert len(nodes) == 1
    return nodes[0]


def test_without_lora() -> None:
    """LoRA がなければ、チェックポイントのモデル・CLIP を直接つなぐ。"""
    workflow = build_workflow(_params())

    assert sorted(node["class_type"] for node in workflow.values()) == sorted(
        [
            "CheckpointLoaderSimple",
            "CLIPTextEncode",
            "CLIPTextEncode",
            "EmptyLatentImage",
            "KSampler",
            "VAEDecode",
            "PreviewImage",
        ]
    )
    ckpt_id, ckpt = _single(workflow, "CheckpointLoaderSimple")
    assert ckpt["inputs"] == {"ckpt_name": MODEL}

    texts = {node["inputs"]["text"]: node for _, node in _nodes_of(workflow, "CLIPTextEncode")}
    assert set(texts) == {"a cute cat", "blurry"}
    assert all(node["inputs"]["clip"] == [ckpt_id, 1] for node in texts.values())

    latent_id, latent = _single(workflow, "EmptyLatentImage")
    assert latent["inputs"] == {"width": 512, "height": 768, "batch_size": 2}

    sampler_id, sampler = _single(workflow, "KSampler")
    positive_id = next(i for i, n in workflow.items() if n["inputs"].get("text") == "a cute cat")
    negative_id = next(i for i, n in workflow.items() if n["inputs"].get("text") == "blurry")
    assert sampler["inputs"] == {
        "model": [ckpt_id, 0],
        "positive": [positive_id, 0],
        "negative": [negative_id, 0],
        "latent_image": [latent_id, 0],
        "seed": 42,
        "steps": 4,
        "cfg": 1.5,
        "sampler_name": "lcm",
        "scheduler": "sgm_uniform",
        "denoise": 1.0,
    }

    decode_id, decode = _single(workflow, "VAEDecode")
    assert decode["inputs"] == {"samples": [sampler_id, 0], "vae": [ckpt_id, 2]}

    preview_id, preview = _single(workflow, "PreviewImage")
    assert preview_id == PREVIEW_NODE_ID
    assert preview["inputs"] == {"images": [decode_id, 0]}


def test_one_lora() -> None:
    """LoRA が1件なら、チェックポイント → LoraLoader → KSampler・CLIPTextEncode とつなぐ。"""
    workflow = build_workflow(_params(loras=(WorkflowLora(name="lcm.safetensors", strength=0.8),)))

    ckpt_id, _ = _single(workflow, "CheckpointLoaderSimple")
    lora_id, lora = _single(workflow, "LoraLoader")
    assert lora["inputs"] == {
        "model": [ckpt_id, 0],
        "clip": [ckpt_id, 1],
        "lora_name": "lcm.safetensors",
        "strength_model": 0.8,
        "strength_clip": 0.8,
    }
    _, sampler = _single(workflow, "KSampler")
    assert sampler["inputs"]["model"] == [lora_id, 0]
    for _, node in _nodes_of(workflow, "CLIPTextEncode"):
        assert node["inputs"]["clip"] == [lora_id, 1]
    # VAE はチェックポイントから
    _, decode = _single(workflow, "VAEDecode")
    assert decode["inputs"]["vae"] == [ckpt_id, 2]


def test_three_loras_in_selected_order() -> None:
    """LoRA が3件なら、選んだ順につなぐ。"""
    loras = (
        WorkflowLora(name="c.safetensors", strength=1.0),
        WorkflowLora(name="a.safetensors", strength=-0.5),
        WorkflowLora(name="b.safetensors", strength=2.0),
    )
    workflow = build_workflow(_params(loras=loras))

    ckpt_id, _ = _single(workflow, "CheckpointLoaderSimple")
    lora_nodes = dict(_nodes_of(workflow, "LoraLoader"))
    assert len(lora_nodes) == 3
    # チェックポイントから順にたどる
    chain: list[str] = []
    source = ckpt_id
    for _ in range(3):
        node_id = next(i for i, n in lora_nodes.items() if n["inputs"]["model"] == [source, 0])
        assert lora_nodes[node_id]["inputs"]["clip"] == [source, 1]
        chain.append(node_id)
        source = node_id
    assert [lora_nodes[i]["inputs"]["lora_name"] for i in chain] == [
        "c.safetensors",
        "a.safetensors",
        "b.safetensors",
    ]
    assert [lora_nodes[i]["inputs"]["strength_model"] for i in chain] == [1.0, -0.5, 2.0]
    assert [lora_nodes[i]["inputs"]["strength_clip"] for i in chain] == [1.0, -0.5, 2.0]
    _, sampler = _single(workflow, "KSampler")
    assert sampler["inputs"]["model"] == [chain[-1], 0]
    for _, node in _nodes_of(workflow, "CLIPTextEncode"):
        assert node["inputs"]["clip"] == [chain[-1], 1]


@pytest.mark.parametrize(("sampler", "scheduler"), [("lcm", "sgm_uniform"), ("euler", "normal")])
def test_sampler_and_scheduler(sampler: str, scheduler: str) -> None:
    """スケジューラーは、lcm なら sgm_uniform、euler なら normal。"""
    workflow = build_workflow(_params(sampler=sampler, steps=20, cfg=7.0))

    _, node = _single(workflow, "KSampler")
    assert node["inputs"]["sampler_name"] == sampler
    assert node["inputs"]["scheduler"] == scheduler
    assert node["inputs"]["steps"] == 20
    assert node["inputs"]["cfg"] == 7.0


def test_node_inputs_reference_existing_nodes() -> None:
    """つなぎ先（[ノードの ID, 出力の番号]）は、どれもワークフローにあるノード。"""
    workflow = build_workflow(
        _params(loras=(WorkflowLora("a", 1.0), WorkflowLora("b", 1.0), WorkflowLora("c", 1.0)))
    )

    for node in workflow.values():
        for value in node["inputs"].values():
            if isinstance(value, list):
                assert value[0] in workflow
