import type { ImageGeneration } from '../../src/services/images/types';

// 画像生成のテストで使うデータ（23_api_image.md の「6.」の JSON の例の形）

/** 画像生成モデル（プロジェクトで許可している） */
export const MODEL_V15 = 'v1-5-pruned-emaonly-fp16.safetensors';
export const MODEL_XL = 'sdxl.safetensors';

/** LoRA（プロジェクトで許可している） */
export const LORA_LCM = 'lcm-lora-sdv1-5.safetensors';
export const LORA_STYLE = 'style.safetensors';

/** 生成の情報（完了。overrides で変える） */
export function imageGeneration(overrides: Partial<ImageGeneration> = {}): ImageGeneration {
  return {
    id: 30,
    status: 'completed',
    queue_position: null,
    prompt: 'a cute cat sitting on a desk, illustration',
    negative_prompt: 'blurry, low quality',
    model: MODEL_V15,
    loras: [{ name: LORA_LCM, strength: 1.0 }],
    width: 512,
    height: 512,
    sampler: 'lcm',
    steps: 4,
    cfg: 1.5,
    seed: 42,
    batch_size: 1,
    images: [{ id: 101, index: 0 }],
    error_message: null,
    created_at: '2026-11-20T10:00:00Z',
    started_at: '2026-11-20T10:00:05Z',
    finished_at: '2026-11-20T10:00:45Z',
    ...overrides,
  };
}

/** 待ちの生成 */
export function queuedGeneration(overrides: Partial<ImageGeneration> = {}): ImageGeneration {
  return imageGeneration({
    status: 'queued',
    queue_position: 0,
    images: [],
    started_at: null,
    finished_at: null,
    ...overrides,
  });
}

/** 生成中の生成 */
export function runningGeneration(overrides: Partial<ImageGeneration> = {}): ImageGeneration {
  return imageGeneration({ status: 'running', images: [], finished_at: null, ...overrides });
}
