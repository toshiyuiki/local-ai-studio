import { apiFetch } from '../../api/client';
import { voiceGenerationsPath, voicesPath } from './paths';
import type {
  VoiceGeneration,
  VoiceGenerationCancelRequest,
  VoiceGenerationCreateRequest,
  VoiceInfo,
} from './types';

// ボイスの API（28_api_voice.md の「5.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/**
 * 使える声の一覧。
 * @throws ApiError 403（ボイスが無効）、503（voice に接続できない）など
 */
export function fetchVoices(projectId: number): Promise<VoiceInfo[]> {
  return apiFetch<VoiceInfo[]>(voicesPath(projectId));
}

/** 自分の生成の一覧（新しい順） */
export function fetchVoiceGenerations(projectId: number): Promise<VoiceGeneration[]> {
  return apiFetch<VoiceGeneration[]>(voiceGenerationsPath(projectId));
}

/**
 * 生成を作る（待ちに入れる。201）。
 * @throws ApiError 400（声・スタイルがない）、403（ボイスが無効）、409（待ちが 3 件）、422、503 など
 */
export function createVoiceGeneration(
  projectId: number,
  request: VoiceGenerationCreateRequest,
): Promise<VoiceGeneration> {
  return apiFetch<VoiceGeneration>(voiceGenerationsPath(projectId), {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

/** 生成を取り消す（待ち・生成中でなければ 409 の ApiError） */
export function cancelVoiceGeneration(
  projectId: number,
  generationId: number,
): Promise<VoiceGeneration> {
  const body: VoiceGenerationCancelRequest = {};
  return apiFetch<VoiceGeneration>(`${voiceGenerationsPath(projectId)}/${generationId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 生成を削除する（204。待ち・生成中なら 409 の ApiError） */
export async function deleteVoiceGeneration(
  projectId: number,
  generationId: number,
): Promise<void> {
  await apiFetch<void>(`${voiceGenerationsPath(projectId)}/${generationId}`, {
    method: 'DELETE',
  });
}
