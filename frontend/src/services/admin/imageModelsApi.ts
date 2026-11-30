import { apiFetch } from '../../api/client';
import type {
  AdminImageModel,
  AdminLora,
  ProjectImageModel,
  ProjectImageModelsUpdateRequest,
  ProjectLora,
  ProjectLorasUpdateRequest,
} from './types';

// 画像生成モデル・LoRA の管理の API（23_api_image.md の「3.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** ComfyUI にある画像生成モデルの一覧（名前の順。ComfyUI に接続できなければ 503 の ApiError） */
export function fetchImageModels(): Promise<AdminImageModel[]> {
  return apiFetch<AdminImageModel[]>('/admin/image-models');
}

/** ComfyUI にある LoRA の一覧（名前の順。ComfyUI に接続できなければ 503 の ApiError） */
export function fetchLoras(): Promise<AdminLora[]> {
  return apiFetch<AdminLora[]>('/admin/loras');
}

/** プロジェクトで許可している画像生成モデル（名前の順） */
export function fetchProjectImageModels(projectId: number): Promise<ProjectImageModel[]> {
  return apiFetch<ProjectImageModel[]>(`/admin/projects/${projectId}/image-models`);
}

/** プロジェクトで許可している LoRA（名前の順） */
export function fetchProjectLoras(projectId: number): Promise<ProjectLora[]> {
  return apiFetch<ProjectLora[]>(`/admin/projects/${projectId}/loras`);
}

/**
 * プロジェクトで許可する画像生成モデルを、names でまとめて置き換える
 * （ComfyUI にないモデルを新しく許可しようとしたら 400、ComfyUI に接続できなければ 503 の ApiError）
 */
export function updateProjectImageModels(
  projectId: number,
  names: readonly string[],
): Promise<ProjectImageModel[]> {
  const body: ProjectImageModelsUpdateRequest = { names: [...names] };
  return apiFetch<ProjectImageModel[]>(`/admin/projects/${projectId}/image-models`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

/** プロジェクトで許可する LoRA を、names でまとめて置き換える（エラーは画像生成モデルと同じ） */
export function updateProjectLoras(
  projectId: number,
  names: readonly string[],
): Promise<ProjectLora[]> {
  const body: ProjectLorasUpdateRequest = { names: [...names] };
  return apiFetch<ProjectLora[]>(`/admin/projects/${projectId}/loras`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}
