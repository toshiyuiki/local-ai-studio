import { apiFetch } from '../../api/client';
import type {
  ImageGeneration,
  ImageGenerationCancelRequest,
  ImageGenerationCreateRequest,
} from './types';

// 画像生成の API（23_api_image.md の「6.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** 画像生成の API のパス */
function generationsPath(projectId: number): string {
  return `/projects/${projectId}/image-generations`;
}

/** 自分の生成の一覧（新しい順） */
export function fetchImageGenerations(projectId: number): Promise<ImageGeneration[]> {
  return apiFetch<ImageGeneration[]>(generationsPath(projectId));
}

/**
 * 生成を作る（待ちに入れる。201）。
 * @throws ApiError 400（許可していないモデル・LoRA）、403（画像生成が無効）、409（待ちが 3 件）、422 など
 */
export function createImageGeneration(
  projectId: number,
  request: ImageGenerationCreateRequest,
): Promise<ImageGeneration> {
  return apiFetch<ImageGeneration>(generationsPath(projectId), {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

/** 生成を取り消す（待ち・生成中でなければ 409 の ApiError） */
export function cancelImageGeneration(
  projectId: number,
  generationId: number,
): Promise<ImageGeneration> {
  const body: ImageGenerationCancelRequest = {};
  return apiFetch<ImageGeneration>(`${generationsPath(projectId)}/${generationId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 生成を削除する（204。待ち・生成中なら 409 の ApiError） */
export async function deleteImageGeneration(
  projectId: number,
  generationId: number,
): Promise<void> {
  await apiFetch<void>(`${generationsPath(projectId)}/${generationId}`, { method: 'DELETE' });
}
