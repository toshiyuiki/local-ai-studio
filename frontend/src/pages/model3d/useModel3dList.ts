import { useQuery } from '@tanstack/react-query';
import {
  isForbiddenError,
  isLoadingQuery,
  toLoadErrorMessage,
} from '../../services/errors/loadErrors';
import { fetchModel3dItems } from '../../services/model3d/model3dApi';
import { model3dFileUrl, model3dPath } from '../../services/model3d/paths';
import { model3dQueryKeys } from '../../services/model3d/queryKeys';
import { formatDateTime } from '../../services/text/dateTime';
import type { Model3dListStatus, Model3dListViewProps } from './Model3dListView';
import { EMPTY_ITEMS_MESSAGE, displayTitle, hasSeparatedComponents } from './model3dModel';
import type { Model3dSectionArgs } from './model3dPresenterShared';

type Model3dListArgs = Model3dSectionArgs & {
  /** 開いている 3D モデルの ID（カードに印を付ける。開いていない・形が正しくないときは null） */
  selectedItemId: number | null;
};

export type Model3dListSection = {
  viewProps: Model3dListViewProps;
  /** 読み込みが 403 か（画面の Presenter がプロジェクトの情報を取り直す） */
  loadForbidden: boolean;
};

// 3D モデルの画面の一覧のフック（18_screen_model3d.md の「3.」の「一覧の区画」）。
// 自分の 3D モデルの一覧を取り、カードの形にする。画面の Presenter からだけ呼ぶ
export function useModel3dList({
  projectId,
  enabled,
  selectedItemId,
}: Model3dListArgs): Model3dListSection {
  const itemsQuery = useQuery({
    queryKey: model3dQueryKeys.items(projectId),
    queryFn: () => fetchModel3dItems(projectId),
    enabled,
  });

  function status(): Model3dListStatus | null {
    if (isLoadingQuery(itemsQuery)) return { kind: 'loading' };
    if (itemsQuery.isError) {
      return { kind: 'error', message: toLoadErrorMessage(itemsQuery.error, '3D モデルの一覧') };
    }
    return null;
  }

  const items = itemsQuery.data ?? [];
  return {
    viewProps: {
      status: status(),
      items: items.map((summary) => ({
        id: summary.id,
        title: displayTitle(summary.title),
        createdAt: formatDateTime(summary.created_at),
        previewUrl: model3dFileUrl(projectId, summary.id, 'preview'),
        to: model3dPath(projectId, summary.id),
        selected: summary.id === selectedItemId,
        hasWarning: hasSeparatedComponents(summary.components),
      })),
      emptyMessage: EMPTY_ITEMS_MESSAGE,
      onReload: () => void itemsQuery.refetch(),
    },
    loadForbidden: isForbiddenError(itemsQuery.error),
  };
}
