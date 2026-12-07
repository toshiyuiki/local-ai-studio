import { apiFetch } from '../../api/client';
import type {
  AdminLlmModel,
  LlmImportFile,
  LlmImportRequest,
  ProjectLlmModel,
  ProjectLlmModelsUpdateRequest,
} from './types';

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

/**
 * LLM を Ollama から削除する（21_api_llm_chat.md の「9.」。LLM の一覧にない・Ollama にないときは 404、
 * Ollama に接続できなければ 503 の ApiError）。名前に「/」を含むモデルもあるので、名前全体をエンコードする
 */
export async function deleteLlmModel(name: string): Promise<void> {
  await apiFetch<void>(`/admin/llm-models/${encodeURIComponent(name)}`, { method: 'DELETE' });
}

/** 取り込みのフォルダにある、取り込める GGUF の一覧（ファイル名の順） */
export function fetchLlmImportFiles(): Promise<LlmImportFile[]> {
  return apiFetch<LlmImportFile[]>('/admin/llm-imports');
}

/**
 * ファイルを Ollama に取り込み、できた LLM を返す
 * （ファイルがないと 404、同じ名前・取り込み中は 409、取り込めないと 400、Ollama に接続できなければ 503）
 */
export function importLlmFile(body: LlmImportRequest): Promise<AdminLlmModel> {
  return apiFetch<AdminLlmModel>('/admin/llm-imports', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
