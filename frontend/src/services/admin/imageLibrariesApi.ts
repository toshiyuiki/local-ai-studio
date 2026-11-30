import { apiFetch, apiUrl } from '../../api/client';
import type {
  ImageLibrary,
  ImageLibraryCreate,
  ImageLibraryUpdate,
  LibraryImage,
  LibraryImageCreate,
  ProjectImageLibrariesUpdate,
  ProjectImageLibrary,
} from './types';

// 画像ライブラリの管理の API（25_api_image_search.md の「3.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** 画像ライブラリの一覧（アーカイブしたものも含む。ID の順） */
export function fetchImageLibraries(): Promise<ImageLibrary[]> {
  return apiFetch<ImageLibrary[]>('/admin/image-libraries');
}

/** 画像ライブラリを作成する（名称が使われていれば 409 の ApiError） */
export function createImageLibrary(body: ImageLibraryCreate): Promise<ImageLibrary> {
  return apiFetch<ImageLibrary>('/admin/image-libraries', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 画像ライブラリの情報（存在しなければ 404 の ApiError） */
export function fetchImageLibrary(libraryId: number): Promise<ImageLibrary> {
  return apiFetch<ImageLibrary>(`/admin/image-libraries/${libraryId}`);
}

/** 画像ライブラリを変更する（送った項目だけを変える。アーカイブ・解除もこれで行う） */
export function updateImageLibrary(
  libraryId: number,
  body: ImageLibraryUpdate,
): Promise<ImageLibrary> {
  return apiFetch<ImageLibrary>(`/admin/image-libraries/${libraryId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

/** 画像の一覧（登録した順） */
export function fetchLibraryImages(libraryId: number): Promise<LibraryImage[]> {
  return apiFetch<LibraryImage[]>(`/admin/image-libraries/${libraryId}/images`);
}

/**
 * 画像を1枚登録する（201。特徴は裏で作るので、status は pending で返る）。
 * 形式・大きさが違えば 400、同じ名前の画像がある・1,000 枚に達していれば 409 の ApiError
 */
export function createLibraryImage(
  libraryId: number,
  body: LibraryImageCreate,
): Promise<LibraryImage> {
  return apiFetch<LibraryImage>(`/admin/image-libraries/${libraryId}/images`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 画像を削除する（204。画像がなければ 404 の ApiError） */
export async function deleteLibraryImage(libraryId: number, imageId: number): Promise<void> {
  await apiFetch<void>(`/admin/image-libraries/${libraryId}/images/${imageId}`, {
    method: 'DELETE',
  });
}

/** エラーになった画像の特徴をやり直す（本文は {}。error 以外の画像なら 409 の ApiError） */
export function retryLibraryImage(libraryId: number, imageId: number): Promise<LibraryImage> {
  return apiFetch<LibraryImage>(`/admin/image-libraries/${libraryId}/images/${imageId}/retry`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

/** サムネイル（WebP）のアドレス。<img> で読む（Cookie で認証される。ready のときだけ返る） */
export function libraryImageThumbnailUrl(libraryId: number, imageId: number): string {
  return apiUrl(`/admin/image-libraries/${libraryId}/images/${imageId}/thumbnail`);
}

/** 元の画像のアドレス。<img> で読む（Cookie で認証される） */
export function libraryImageOriginalUrl(libraryId: number, imageId: number): string {
  return apiUrl(`/admin/image-libraries/${libraryId}/images/${imageId}/original`);
}

/** プロジェクトに割り当てた画像ライブラリ（アーカイブしたものも含む） */
export function fetchProjectImageLibraries(projectId: number): Promise<ProjectImageLibrary[]> {
  return apiFetch<ProjectImageLibrary[]>(`/admin/projects/${projectId}/image-libraries`);
}

/**
 * プロジェクトに割り当てる画像ライブラリを、ids でまとめて置き換える
 * （存在しない画像ライブラリ・アーカイブした画像ライブラリを新しく割り当てようとしたら 400、
 *  同時のほかの設定と重なったら 409 の ApiError）
 */
export function updateProjectImageLibraries(
  projectId: number,
  ids: readonly number[],
): Promise<ProjectImageLibrary[]> {
  const body: ProjectImageLibrariesUpdate = { library_ids: [...ids] };
  return apiFetch<ProjectImageLibrary[]>(`/admin/projects/${projectId}/image-libraries`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}
