import { apiFetch } from '../../api/client';
import type { AdminLlmModel, ProjectLlmModel, ProjectLlmModelsUpdateRequest } from './types';

// LLM の管理の API（21_api_llm_chat.md の「3.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** Ollama にある LLM の一覧（名前の順。Ollama に接続できなければ 503 の ApiError） */
export function fetchLlmModels(): Promise<AdminLlmModel[]> {
  return apiFetch<AdminLlmModel[]>('/admin/llm-models');
}

/** プロジェクトで許可している LLM（名前の順） */
export function fetchProjectLlmModels(projectId: number): Promise<ProjectLlmModel[]> {
  return apiFetch<ProjectLlmModel[]>(`/admin/projects/${projectId}/llm-models`);
}

/**
 * プロジェクトで許可する LLM を、names でまとめて置き換える
 * （Ollama にないモデルを新しく許可しようとしたら 400、Ollama に接続できなければ 503 の ApiError）
 */
export function updateProjectLlmModels(
  projectId: number,
  names: readonly string[],
): Promise<ProjectLlmModel[]> {
  const body: ProjectLlmModelsUpdateRequest = { names: [...names] };
  return apiFetch<ProjectLlmModel[]>(`/admin/projects/${projectId}/llm-models`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}
