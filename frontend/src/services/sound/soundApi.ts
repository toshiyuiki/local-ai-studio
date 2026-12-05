import { apiFetch } from '../../api/client';
import { soundGenerationsPath } from './paths';
import type {
  SoundGeneration,
  SoundGenerationCancelRequest,
  SoundGenerationCreateRequest,
} from './types';

// 効果音の API（27_api_sound.md の「5.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** 自分の生成の一覧（新しい順） */
export function fetchSoundGenerations(projectId: number): Promise<SoundGeneration[]> {
  return apiFetch<SoundGeneration[]>(soundGenerationsPath(projectId));
}

/**
 * 生成を作る（待ちに入れる。201）。
 * @throws ApiError 403（効果音が無効）、409（待ちが 3 件）、422 など
 */
export function createSoundGeneration(
  projectId: number,
  request: SoundGenerationCreateRequest,
): Promise<SoundGeneration> {
  return apiFetch<SoundGeneration>(soundGenerationsPath(projectId), {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

/** 生成を取り消す（待ち・生成中でなければ 409 の ApiError） */
export function cancelSoundGeneration(
  projectId: number,
  generationId: number,
): Promise<SoundGeneration> {
  const body: SoundGenerationCancelRequest = {};
  return apiFetch<SoundGeneration>(`${soundGenerationsPath(projectId)}/${generationId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 生成を削除する（204。待ち・生成中なら 409 の ApiError） */
export async function deleteSoundGeneration(
  projectId: number,
  generationId: number,
): Promise<void> {
  await apiFetch<void>(`${soundGenerationsPath(projectId)}/${generationId}`, {
    method: 'DELETE',
  });
}
