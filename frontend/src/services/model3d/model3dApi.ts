import { apiFetch, apiFetchText } from '../../api/client';
import type {
  Model3dItem,
  Model3dItemCreateRequest,
  Model3dItemSummary,
  Model3dItemUpdateRequest,
} from './types';
import { model3dGuideApiPath, model3dItemsApiPath } from './paths';

// 3D モデルの API（26_api_model3d.md の「4.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** 自分の 3D モデルの一覧（新しい順。台本は含まない） */
export function fetchModel3dItems(projectId: number): Promise<Model3dItemSummary[]> {
  return apiFetch<Model3dItemSummary[]>(model3dItemsApiPath(projectId));
}

/**
 * 3D モデルの情報（台本を含む）。
 * @throws ApiError 404（ない・ほかのユーザーのもの・削除したもの）、403（3D モデルが無効）など
 */
export function fetchModel3dItem(projectId: number, itemId: number): Promise<Model3dItem> {
  return apiFetch<Model3dItem>(model3dItemsApiPath(projectId, itemId));
}

/**
 * 台本から 3D モデルを作って保存する（201）。
 * @throws ApiError 400（台本のエラーなど。detail をそのまま出す）、403、503（forma-runner に接続できない）、422 など
 */
export function createModel3dItem(
  projectId: number,
  request: Model3dItemCreateRequest,
): Promise<Model3dItem> {
  return apiFetch<Model3dItem>(model3dItemsApiPath(projectId), {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

/** 3D モデルの名前を変える（200。3D モデルの情報を返す） */
export function updateModel3dItemTitle(
  projectId: number,
  itemId: number,
  title: string,
): Promise<Model3dItem> {
  const body: Model3dItemUpdateRequest = { title };
  return apiFetch<Model3dItem>(model3dItemsApiPath(projectId, itemId), {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

/** 3D モデルを削除する（204） */
export async function deleteModel3dItem(projectId: number, itemId: number): Promise<void> {
  await apiFetch<void>(model3dItemsApiPath(projectId, itemId), { method: 'DELETE' });
}

/**
 * LLM 用の説明（text/plain）。
 * @throws ApiError 503（forma-runner に接続できない）、403 など
 */
export function fetchModel3dGuide(projectId: number): Promise<string> {
  return apiFetchText(model3dGuideApiPath(projectId));
}
