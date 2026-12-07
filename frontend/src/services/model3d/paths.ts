import { apiUrl } from '../../api/client';
import { projectPath } from '../projects/features';

// 3D モデルの画面のアドレス（18_screen_model3d.md の「1.」）と、API・ファイルのアドレス（26_api_model3d.md の「4.」）

/** 3D モデルの画面のアドレス（3D モデルを指定すれば、その詳細を開いた状態） */
export function model3dPath(projectId: number, itemId?: number): string {
  const base = projectPath(projectId, 'model3d');
  return itemId === undefined ? base : `${base}/${itemId}`;
}

/** 3D モデルの API のパス（/api より後ろ。ID を指定すれば 1 件） */
export function model3dItemsApiPath(projectId: number, itemId?: number): string {
  const base = `/projects/${projectId}/model3d-items`;
  return itemId === undefined ? base : `${base}/${itemId}`;
}

/** LLM 用の説明の API のパス（/api より後ろ） */
export function model3dGuideApiPath(projectId: number): string {
  return `/projects/${projectId}/model3d-guide`;
}

/** 3D モデルのファイルの種類（プレビューの PNG・GLB・STL） */
export type Model3dFileKind = 'preview' | 'glb' | 'stl';

/** ダウンロードできるファイルの種類（GLB・STL。拡張子にも使う） */
export type Model3dDownloadKind = Exclude<Model3dFileKind, 'preview'>;

/** 3D モデルのファイルのアドレス（/api/projects/{id}/model3d-items/{item_id}/preview など。<img>・<a>・GLB の読み込みで使う） */
export function model3dFileUrl(projectId: number, itemId: number, kind: Model3dFileKind): string {
  return apiUrl(`${model3dItemsApiPath(projectId, itemId)}/${kind}`);
}
