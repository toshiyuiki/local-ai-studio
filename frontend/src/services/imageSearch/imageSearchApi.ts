import { apiFetch, apiUrl } from '../../api/client';
import type { ImageSearchRequest, ImageSearchResponse, ProjectLibraryImage } from './types';

// 画像検索の API（25_api_image_search.md の「6.」）と画像ライブラリの画像の一覧（「11.」）の呼び出し関数と、
// ライブラリの画像のアドレス。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/**
 * 画像を検索する（問い合わせの画像は保存されない）。
 * @throws ApiError 400（使えないライブラリ・画像として読めない）、403（画像検索が無効）、
 *   503（画像の特徴を作るサービスに接続できない）、422 など
 */
export function searchImages(
  projectId: number,
  request: ImageSearchRequest,
): Promise<ImageSearchResponse> {
  return apiFetch<ImageSearchResponse>(`/projects/${projectId}/image-search`, {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

/**
 * プロジェクトの画像ライブラリの画像の一覧を取得する（ready の画像だけ。登録した順）。
 * @throws ApiError 404（ライブラリがプロジェクトに割り当てられていない・アーカイブされた）、
 *   403（画像検索が無効）など
 */
export function fetchProjectLibraryImages(
  projectId: number,
  libraryId: number,
): Promise<ProjectLibraryImage[]> {
  return apiFetch<ProjectLibraryImage[]>(
    `/projects/${projectId}/image-libraries/${libraryId}/images`,
  );
}

/** ライブラリの画像のパス（プロジェクトのメンバー向け） */
function libraryImagePath(projectId: number, imageId: number): string {
  return `/projects/${projectId}/library-images/${imageId}`;
}

/**
 * ライブラリの画像のサムネイルのアドレス（/api/projects/{id}/library-images/{image_id}/thumbnail）。
 * 画面は <img> で読み込む（Cookie で認証される）
 */
export function projectLibraryImageThumbnailUrl(projectId: number, imageId: number): string {
  return apiUrl(`${libraryImagePath(projectId, imageId)}/thumbnail`);
}

/** ライブラリの元の画像のアドレス（/api/projects/{id}/library-images/{image_id}/original） */
export function projectLibraryImageOriginalUrl(projectId: number, imageId: number): string {
  return apiUrl(`${libraryImagePath(projectId, imageId)}/original`);
}
