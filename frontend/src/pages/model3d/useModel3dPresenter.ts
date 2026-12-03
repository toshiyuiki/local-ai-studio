import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import type { ProjectFeatureViewProps } from '../../components/ProjectFeatureView';
import { useProjectOutletContext } from '../../layouts/ProjectLayout/projectOutletContext';
import { copyText } from '../../services/clipboard/clipboard';
import {
  isForbiddenError,
  isLoadingQuery,
  isNotFoundError,
  toLoadErrorMessage,
} from '../../services/errors/loadErrors';
import {
  createModel3dItem,
  deleteModel3dItem,
  fetchModel3dGuide,
  fetchModel3dItem,
  fetchModel3dItems,
  updateModel3dItemTitle,
} from '../../services/model3d/model3dApi';
import { model3dFileUrl, model3dPath } from '../../services/model3d/paths';
import { model3dQueryKeys } from '../../services/model3d/queryKeys';
import type { Model3dItem, Model3dItemCreateRequest } from '../../services/model3d/types';
import { FEATURE_DISABLED_MESSAGE, featureInfo } from '../../services/projects/features';
import { projectQueryKeys } from '../../services/projects/queryKeys';
import { parseRouteId } from '../../services/routing/routeParams';
import { formatDateTime } from '../../services/text/dateTime';
import type { Model3dDetailItem, Model3dDetailViewProps } from './Model3dDetailView';
import type { Model3dListStatus } from './Model3dListView';
import type { Model3dNotice } from './Model3dScriptFormView';
import type { Model3dViewProps } from './Model3dView';
import {
  CLIPBOARD_FAILED_MESSAGE,
  DELETE_CONFIRM_MESSAGE,
  EMPTY_ITEMS_MESSAGE,
  ERROR_COPIED_MESSAGE,
  GUIDE_COPIED_MESSAGE,
  INITIAL_SCRIPT_FORM,
  NOT_FOUND_MESSAGE,
  NO_SCRIPT_FORM_ERRORS,
  REPLACE_CONFIRM_MESSAGE,
  SCRIPT_HELP,
  checkScriptForm,
  componentsWarning,
  displayTitle,
  downloadFileName,
  formatModel3dStats,
  formatScriptLength,
  shouldConfirmReplace,
  toCreateErrorAction,
  toGuideCopyErrorMessage,
  toOperationErrorMessage,
  validateModel3dTitle,
  type ScriptForm,
} from './model3dModel';

/** 台本の区画の状態（ほかのプロジェクトへ移ったら、まとめて捨てる） */
type FormState = {
  form: ScriptForm;
  /** 「作る」を押したあとか（押すまでは確認の理由を出さない） */
  showErrors: boolean;
  /** 台本のエラー（400） */
  scriptError: string | null;
  /** そのほかの「作る」のエラー */
  sendError: string | null;
  /** コピーの結果のお知らせ */
  notice: Model3dNotice | null;
  /** 区画までスクロールする合図（「台本を入力欄に写す」のたびに増やす） */
  scrollRequest: number;
};

const INITIAL_FORM_STATE: FormState = {
  form: INITIAL_SCRIPT_FORM,
  showErrors: false,
  scriptError: null,
  sendError: null,
  notice: null,
  scrollRequest: 0,
};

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

/** プロジェクトの情報を取り直す（3D モデルの有効・無効が変わったとき） */
function refreshProjectOf(queryClient: QueryClient, projectId: number) {
  void queryClient.invalidateQueries({ queryKey: projectQueryKeys.detail(projectId) });
}

export type Model3dPresenter = {
  /** 3D モデルが無効なプロジェクトのときの表示。有効なら null */
  disabledViewProps: ProjectFeatureViewProps | null;
  viewProps: Model3dViewProps;
};

/** 詳細に出す形にする */
function toDetailItem(item: Model3dItem, projectId: number): Model3dDetailItem {
  const title = displayTitle(item.title);
  const fileUrl = (kind: 'preview' | 'glb' | 'stl') => model3dFileUrl(projectId, item.id, kind);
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

// 3D モデルの画面の Presenter（18_screen_model3d.md）。
// 台本の区画（確認・作る・LLM 用の説明とエラーのコピー）、選んだ 3D モデルの詳細（名前の変更・台本を写す・削除）、自分の 3D モデルの一覧を扱う。
// 画面での確認は表示のためだけで、メンバー・機能・3D モデルの持ち主はサーバーが確かめる
export function useModel3dPresenter(): Model3dPresenter {
  const { project } = useProjectOutletContext();
  const projectId = project.id;
  const enabled = project.features.model3d;
  const params = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // 詳細を開いているか（/model3d/:itemId）。ID の形が正しくないときは、見つからないとして扱う
  const hasItemParam = params.itemId !== undefined;
  const itemId = parseRouteId(params.itemId);

  const [formState, setFormState] = useState<FormState>(INITIAL_FORM_STATE);
  const [detailState, setDetailState] = useState<DetailState>(INITIAL_DETAIL_STATE);

  function patchForm(patch: Partial<FormState>) {
    setFormState((state) => ({ ...state, ...patch }));
  }
  function patchDetail(patch: Partial<DetailState>) {
    setDetailState((state) => ({ ...state, ...patch }));
  }

  // ほかのプロジェクトへ移ったら、入力・メッセージを捨てる
  const [scopeProjectId, setScopeProjectId] = useState(projectId);
  if (scopeProjectId !== projectId) {
    setScopeProjectId(projectId);
    setFormState(INITIAL_FORM_STATE);
  }
  // 別の 3D モデルを開いたら、名前の変更・確認のダイアログ・エラーを捨てる
  const detailScope = `${projectId}/${params.itemId ?? ''}`;
  const [scopeDetail, setScopeDetail] = useState(detailScope);
  if (scopeDetail !== detailScope) {
    setScopeDetail(detailScope);
    setDetailState(INITIAL_DETAIL_STATE);
  }

  const itemsQuery = useQuery({
    queryKey: model3dQueryKeys.items(projectId),
    queryFn: () => fetchModel3dItems(projectId),
    enabled,
  });
  const itemQuery = useQuery({
    queryKey: model3dQueryKeys.item(projectId, itemId ?? 0),
    queryFn: () => fetchModel3dItem(projectId, itemId ?? 0),
    enabled: enabled && itemId !== null,
  });
  const item = itemId !== null ? (itemQuery.data ?? null) : null;

  // 読み込みが 403（3D モデルが無効になった）なら、プロジェクトの情報を取り直す（無効の表示に変わる）
  const forbidden = isForbiddenError(itemsQuery.error) || isForbiddenError(itemQuery.error);
  useEffect(() => {
    if (forbidden) refreshProjectOf(queryClient, projectId);
  }, [forbidden, projectId, queryClient]);

  const refreshProject = () => refreshProjectOf(queryClient, projectId);

  /** 一覧を取り直す */
  function refreshItems() {
    return queryClient.invalidateQueries({ queryKey: model3dQueryKeys.items(projectId) });
  }

  /** 詳細と一覧に、変わった 3D モデルを反映する */
  function storeItem(updated: Model3dItem) {
    queryClient.setQueryData(model3dQueryKeys.item(projectId, updated.id), updated);
    void refreshItems();
  }

  const createMutation = useMutation({
    mutationFn: (request: Model3dItemCreateRequest) => createModel3dItem(projectId, request),
    onSuccess: (created) => {
      // 入力はそのまま残す（少し直して作り直せるように）
      storeItem(created);
      void navigate(model3dPath(projectId, created.id));
    },
    onError: (error) => {
      const action = toCreateErrorAction(error);
      patchForm({ scriptError: action.scriptError, sendError: action.sendError });
      if (action.refetchProject) refreshProject();
    },
  });

  const guideMutation = useMutation({
    mutationFn: async () => {
      const guide = await fetchModel3dGuide(projectId);
      await copyText(guide);
    },
    onSuccess: () => patchForm({ notice: { kind: 'info', text: GUIDE_COPIED_MESSAGE } }),
    onError: (error) => {
      const text = toGuideCopyErrorMessage(error);
      patchForm({ notice: text ? { kind: 'error', text } : null });
      if (isForbiddenError(error)) refreshProject();
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, title }: { id: number; title: string }) =>
      updateModel3dItemTitle(projectId, id, title),
    onSuccess: (updated) => {
      storeItem(updated);
      patchDetail({ rename: null });
    },
    onError: (error) => patchDetail({ message: toOperationErrorMessage(error, '保存') }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteModel3dItem(projectId, id),
    onSuccess: (_, id) => {
      // 詳細を閉じてから、消した 3D モデルの情報を捨てる（取り直して 404 を出さないため）
      void navigate(model3dPath(projectId));
      queryClient.removeQueries({ queryKey: model3dQueryKeys.item(projectId, id) });
      void refreshItems();
    },
    onError: (error) => patchDetail({ message: toOperationErrorMessage(error, '削除') }),
    onSettled: () => patchDetail({ confirm: null }),
  });

  const { form } = formState;
  const check = checkScriptForm(form);
  const errors = formState.showErrors ? check.errors : NO_SCRIPT_FORM_ERRORS;

  function submit() {
    if (createMutation.isPending) return;
    if (check.request === null) {
      patchForm({ showErrors: true });
      return;
    }
    // 前のエラーは、次に「作る」を押すまで残す（ここで消す）
    patchForm({ showErrors: true, scriptError: null, sendError: null, notice: null });
    createMutation.mutate(check.request);
  }

  async function copyScriptError() {
    const text = formState.scriptError;
    if (text === null) return;
    try {
      await copyText(text);
      patchForm({ notice: { kind: 'info', text: ERROR_COPIED_MESSAGE } });
    } catch {
      patchForm({ notice: { kind: 'error', text: CLIPBOARD_FAILED_MESSAGE } });
    }
  }

  /** 3D モデルの名前と台本を、台本の区画に写す */
  function copyItemToForm(source: Model3dItem) {
    setFormState((state) => ({
      ...state,
      form: { title: source.title, script: source.script },
      scrollRequest: state.scrollRequest + 1,
    }));
  }

  function listStatus(): Model3dListStatus | null {
    if (isLoadingQuery(itemsQuery)) return { kind: 'loading' };
    if (itemsQuery.isError) {
      return { kind: 'error', message: toLoadErrorMessage(itemsQuery.error, '3D モデルの一覧') };
    }
    return null;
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
        busy: deleteMutation.isPending,
        onConfirm: () => {
          if (!deleteMutation.isPending) deleteMutation.mutate(item.id);
        },
        onCancel: () => {
          if (!deleteMutation.isPending) close();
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

  function detail(): Model3dDetailViewProps | null {
    if (!hasItemParam) return null;
    const rename = detailState.rename;
    return {
      status: detailStatus(),
      item: item ? toDetailItem(item, projectId) : null,
      rename: rename ? { ...rename, saving: renameMutation.isPending } : null,
      message: detailState.message,
      confirm: confirmDialog(),
      deleting: deleteMutation.isPending,
      onReload: () => void itemQuery.refetch(),
      onRenameStart: () => {
        if (item) patchDetail({ rename: { value: item.title, error: null }, message: null });
      },
      onRenameChange: (value) => patchDetail({ rename: { value, error: null } }),
      onRenameSave: () => {
        if (!item || !rename || renameMutation.isPending) return;
        const error = validateModel3dTitle(rename.value);
        if (error) {
          patchDetail({ rename: { ...rename, error } });
          return;
        }
        patchDetail({ message: null });
        renameMutation.mutate({ id: item.id, title: rename.value });
      },
      onRenameCancel: () => {
        if (!renameMutation.isPending) patchDetail({ rename: null });
      },
      onCopyToForm: () => {
        if (!item) return;
        if (shouldConfirmReplace(form, item)) {
          patchDetail({ confirm: 'replace' });
        } else {
          copyItemToForm(item);
        }
      },
      onDelete: () => {
        if (item) patchDetail({ confirm: 'delete', message: null });
      },
    };
  }

  const title = featureInfo('model3d').label;
  const items = itemsQuery.data ?? [];

  return {
    disabledViewProps: enabled ? null : { title, message: FEATURE_DISABLED_MESSAGE },
    viewProps: {
      title,
      form: {
        help: SCRIPT_HELP,
        notice: formState.notice,
        values: form,
        errors,
        scriptLength: formatScriptLength(form.script),
        submitting: createMutation.isPending,
        copyingGuide: guideMutation.isPending,
        scriptError: formState.scriptError,
        sendError: formState.sendError,
        scrollRequest: formState.scrollRequest,
        onTitleChange: (value) =>
          setFormState((state) => ({ ...state, form: { ...state.form, title: value } })),
        onScriptChange: (value) =>
          setFormState((state) => ({ ...state, form: { ...state.form, script: value } })),
        onSubmit: submit,
        onCopyGuide: () => {
          if (guideMutation.isPending) return;
          patchForm({ notice: null });
          guideMutation.mutate();
        },
        onCopyScriptError: () => void copyScriptError(),
      },
      detail: detail(),
      list: {
        status: listStatus(),
        items: items.map((summary) => ({
          id: summary.id,
          title: displayTitle(summary.title),
          createdAt: formatDateTime(summary.created_at),
          previewUrl: model3dFileUrl(projectId, summary.id, 'preview'),
          to: model3dPath(projectId, summary.id),
          selected: summary.id === itemId,
          hasWarning: summary.components >= 2,
        })),
        emptyMessage: EMPTY_ITEMS_MESSAGE,
        onReload: () => void itemsQuery.refetch(),
      },
    },
  };
}
