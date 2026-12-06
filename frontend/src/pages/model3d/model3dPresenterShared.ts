import { useEffect } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { model3dQueryKeys } from '../../services/model3d/queryKeys';
import type { Model3dItem } from '../../services/model3d/types';
import { projectQueryKeys } from '../../services/projects/queryKeys';

// 3D モデルの画面の区画のフック（台本の区画・詳細・一覧）で共通の処理（06_frontend_architecture.md の「2.」。フェーズ12 で分けた）

/** 区画のフックに渡す、画面の Presenter が読んだ値 */
export type Model3dSectionArgs = {
  /** 開いているプロジェクトの ID */
  projectId: number;
  /** プロジェクトで 3D モデルが有効か（無効なら問い合わせない） */
  enabled: boolean;
};

/** プロジェクトの情報を取り直す（3D モデルの有効・無効が変わったとき） */
export function refreshProjectOf(queryClient: QueryClient, projectId: number) {
  void queryClient.invalidateQueries({ queryKey: projectQueryKeys.detail(projectId) });
}

/** プロジェクトの 3D モデルの一覧を取り直す */
export function refreshItemsOf(queryClient: QueryClient, projectId: number) {
  return queryClient.invalidateQueries({ queryKey: model3dQueryKeys.items(projectId) });
}

/** 詳細と一覧に、変わった 3D モデルを反映する（送ったプロジェクトのキャッシュに入れる） */
export function storeItemOf(queryClient: QueryClient, sentProjectId: number, updated: Model3dItem) {
  queryClient.setQueryData(model3dQueryKeys.item(sentProjectId, updated.id), updated);
  void refreshItemsOf(queryClient, sentProjectId);
}

/**
 * ほかのプロジェクトへ移ったら（画面は作り直されない）、前のプロジェクトで送っている途中の送信から、この画面を外す。
 * 外した送信の呼び出しごとの callback（画面の移動・表示）は動かない。キャッシュの更新は送ったプロジェクトの ID で行う。
 * 渡す reset は useMutation が返すもの（描き直しても変わらない）。区画のフックは送信を 2 つずつ持つ
 */
export function useResetMutationsOnProjectChange(
  projectId: number,
  resetFirst: () => void,
  resetSecond: () => void,
) {
  useEffect(() => {
    return () => {
      resetFirst();
      resetSecond();
    };
  }, [projectId, resetFirst, resetSecond]);
}
