import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import {
  isForbiddenError,
  isLoadingQuery,
  isNotFoundError,
  toLoadErrorMessage,
} from '../../services/errors/loadErrors';
import { toOperationErrorMessage } from '../../services/errors/operationErrors';
import {
  deleteModel3dItem,
  fetchModel3dItem,
  updateModel3dItemTitle,
} from '../../services/model3d/model3dApi';
import { model3dFileUrl, model3dPath, type Model3dFileKind } from '../../services/model3d/paths';
import { model3dQueryKeys } from '../../services/model3d/queryKeys';
import type { Model3dItem } from '../../services/model3d/types';
import { formatDateTime } from '../../services/text/dateTime';
import type { Model3dDetailItem, Model3dDetailViewProps } from './Model3dDetailView';
import {
  DELETE_CONFIRM_MESSAGE,
  NOT_FOUND_MESSAGE,
  REPLACE_CONFIRM_MESSAGE,
  componentsWarning,
  displayTitle,
  downloadFileName,
  formatModel3dStats,
  shouldConfirmReplace,
  validateModel3dTitle,
  type ScriptForm,
} from './model3dModel';
import {
  refreshItemsOf,
  storeItemOf,
  useResetMutationOnProjectChange,
  type Model3dSectionArgs,
} from './model3dPresenterShared';

/** 詳細の状態（別の 3D モデルを開いたら、まとめて捨てる） */
type DetailState = {
  /** 名前の変更の入力（変えていないときは null） */
  rename: { value: string; error: string | null } | null;
  /** 名前の変更・削除のエラー */
  message: string | null;
  /** 開いている確認のダイアログ */
  confirm: 'delete' | 'replace' | null;
};

const INITIAL_DETAIL_STATE: DetailState = { rename: null, message: null, confirm: null };

/** 名前の変更の変数 */
type RenameVariables = { projectId: number; id: number; title: string };

/** 削除の変数 */
type DeleteVariables = { projectId: number; id: number };

type Model3dDetailArgs = Model3dSectionArgs & {
  /** 画面のアドレスの :itemId（詳細を開いていないときは undefined） */
  itemParam: string | undefined;
  /** :itemId を数にしたもの（形が正しくないときは null） */
  itemId: number | null;
  /** 台本の区画の今の入力（「台本を入力欄に写す」で、確認するかを決めるため） */
  form: ScriptForm;
  /** 台本の区画に写す（台本の区画のフックが返すもの） */
  copyItemToForm: (source: Model3dItem) => void;
};

export type Model3dDetailSection = {
  /** 詳細の表示（詳細を開いていないときは null） */
  viewProps: Model3dDetailViewProps | null;
  /** 読み込みが 403 か（画面の Presenter がプロジェクトの情報を取り直す） */
  loadForbidden: boolean;
};

/** 詳細に出す形にする */
function toDetailItem(item: Model3dItem, projectId: number): Model3dDetailItem {
  const title = displayTitle(item.title);
  const fileUrl = (kind: Model3dFileKind) => model3dFileUrl(projectId, item.id, kind);
  return {
    title,
    glbUrl: fileUrl('glb'),
    viewerLabel: `${title}の 3D 表示`,
    previewUrl: fileUrl('preview'),
    previewAlt: `${title}のプレビュー`,
    stats: formatModel3dStats(item),
    createdAt: formatDateTime(item.created_at),
    componentsWarning: componentsWarning(item.components),
    warnings: item.warnings,
    downloads: [
      {
        label: 'GLB をダウンロード',
        href: fileUrl('glb'),
        fileName: downloadFileName(item, 'glb'),
      },
      {
        label: 'STL をダウンロード',
        href: fileUrl('stl'),
        fileName: downloadFileName(item, 'stl'),
      },
    ],
    script: item.script,
  };
}

// 3D モデルの画面の詳細のフック（18_screen_model3d.md の「3.」「7.」の「詳細の区画」）。
// 選んだ 3D モデルの取得・名前の変更・台本を写す・削除・確認のダイアログを扱う。画面の Presenter からだけ呼ぶ
export function useModel3dDetail({
  projectId,
  enabled,
  itemParam,
  itemId,
  form,
  copyItemToForm,
}: Model3dDetailArgs): Model3dDetailSection {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [detailState, setDetailState] = useState<DetailState>(INITIAL_DETAIL_STATE);
  function patchDetail(patch: Partial<DetailState>) {
    setDetailState((state) => ({ ...state, ...patch }));
  }

  // 別の 3D モデルを開いたら、名前の変更・確認のダイアログ・エラーを捨てる
  const detailScope = `${projectId}/${itemParam ?? ''}`;
  const [scopeDetail, setScopeDetail] = useState(detailScope);
  if (scopeDetail !== detailScope) {
    setScopeDetail(detailScope);
    setDetailState(INITIAL_DETAIL_STATE);
  }

  const itemQuery = useQuery({
    queryKey: model3dQueryKeys.item(projectId, itemId ?? 0),
    queryFn: () => fetchModel3dItem(projectId, itemId ?? 0),
    enabled: enabled && itemId !== null,
  });
  const item = itemId !== null ? (itemQuery.data ?? null) : null;

  // 送信の設定と呼び出しごとの callback の分け方は、台本の区画（useModel3dScriptForm.ts）と同じ
  const renameMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, id, title }: RenameVariables) =>
      updateModel3dItemTitle(sentProjectId, id, title),
    onSuccess: (updated, { projectId: sentProjectId }) =>
      storeItemOf(queryClient, sentProjectId, updated),
  });

  const deleteMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, id }: DeleteVariables) =>
      deleteModel3dItem(sentProjectId, id),
    onSuccess: (_, { projectId: sentProjectId, id }) => {
      // 画面から外れていたとき（もう見ていない）は、ここで消した 3D モデルの情報を捨てる。
      // 見ている間は、呼び出しごとの callback で詳細を閉じてから捨てる（取り直して 404 を出さないため）
      queryClient.removeQueries({
        queryKey: model3dQueryKeys.item(sentProjectId, id),
        type: 'inactive',
      });
      void refreshItemsOf(queryClient, sentProjectId);
    },
  });

  useResetMutationOnProjectChange(projectId, renameMutation.reset);
  useResetMutationOnProjectChange(projectId, deleteMutation.reset);

  // 送っている途中の状態は、送ったプロジェクトを開いているときだけ出す（理由は台本の区画（useModel3dScriptForm.ts）と同じ。
  // 切り替えた先では押せる。切り替えてから reset が動くまでの 1 回の描画でも出さないため）
  const renaming = renameMutation.isPending && renameMutation.variables?.projectId === projectId;
  const deleting = deleteMutation.isPending && deleteMutation.variables?.projectId === projectId;

  function saveRename(id: number, title: string) {
    const sentProjectId = projectId;
    renameMutation.mutate(
      { projectId: sentProjectId, id, title },
      {
        onSuccess: () => {
          patchDetail({ rename: null });
        },
        onError: (error) => {
          patchDetail({ message: toOperationErrorMessage(error, '保存') });
        },
      },
    );
  }

  function deleteItem(id: number) {
    const sentProjectId = projectId;
    deleteMutation.mutate(
      { projectId: sentProjectId, id },
      {
        onSuccess: () => {
          // 詳細を閉じてから、消した 3D モデルの情報を捨てる（取り直して 404 を出さないため）
          void navigate(model3dPath(sentProjectId));
          queryClient.removeQueries({ queryKey: model3dQueryKeys.item(sentProjectId, id) });
        },
        onError: (error) => {
          patchDetail({ message: toOperationErrorMessage(error, '削除') });
        },
        onSettled: () => {
          patchDetail({ confirm: null });
        },
      },
    );
  }

  // 下の 3 つは描画のたびに作り直し、その描画の item・名前の変更の入力を使う

  function startRename() {
    if (item) patchDetail({ rename: { value: item.title, error: null }, message: null });
  }

  /** 名前の変更の入力を確かめて、保存する */
  function submitRename() {
    const rename = detailState.rename;
    if (!item || !rename || renaming) return;
    const error = validateModel3dTitle(rename.value);
    if (error) {
      patchDetail({ rename: { ...rename, error } });
      return;
    }
    patchDetail({ message: null });
    saveRename(item.id, rename.value);
  }

  /** 台本を入力欄に写す（入力を置き換えるときは、先に確認のダイアログを出す） */
  function copyToForm() {
    if (!item) return;
    if (shouldConfirmReplace(form, item)) {
      patchDetail({ confirm: 'replace' });
    } else {
      copyItemToForm(item);
    }
  }

  function detailStatus(): Model3dDetailViewProps['status'] {
    if (itemId === null || isNotFoundError(itemQuery.error)) {
      return { kind: 'notFound', message: NOT_FOUND_MESSAGE };
    }
    if (isLoadingQuery(itemQuery)) return { kind: 'loading' };
    if (itemQuery.isError) {
      return { kind: 'error', message: toLoadErrorMessage(itemQuery.error, '3D モデル') };
    }
    return null;
  }

  function confirmDialog(): Model3dDetailViewProps['confirm'] {
    if (item === null) return null;
    const close = () => patchDetail({ confirm: null });
    if (detailState.confirm === 'delete') {
      return {
        title: '3D モデルを削除する',
        message: DELETE_CONFIRM_MESSAGE,
        confirmLabel: '削除する',
        danger: true,
        busy: deleting,
        onConfirm: () => {
          if (!deleting) deleteItem(item.id);
        },
        onCancel: () => {
          if (!deleting) close();
        },
      };
    }
    if (detailState.confirm === 'replace') {
      return {
        title: '台本を入力欄に写す',
        message: REPLACE_CONFIRM_MESSAGE,
        confirmLabel: '置き換える',
        onConfirm: () => {
          copyItemToForm(item);
          close();
        },
        onCancel: close,
      };
    }
    return null;
  }

  function viewProps(): Model3dDetailViewProps | null {
    if (itemParam === undefined) return null;
    const rename = detailState.rename;
    return {
      status: detailStatus(),
      item: item ? toDetailItem(item, projectId) : null,
      rename: rename ? { ...rename, saving: renaming } : null,
      message: detailState.message,
      confirm: confirmDialog(),
      deleting,
      onReload: () => void itemQuery.refetch(),
      onRenameStart: startRename,
      onRenameChange: (value) => patchDetail({ rename: { value, error: null } }),
      onRenameSave: submitRename,
      onRenameCancel: () => {
        if (!renaming) patchDetail({ rename: null });
      },
      onCopyToForm: copyToForm,
      onDelete: () => {
        if (item) patchDetail({ confirm: 'delete', message: null });
      },
    };
  }

  return {
    viewProps: viewProps(),
    loadForbidden: isForbiddenError(itemQuery.error),
  };
}
