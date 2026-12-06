import { useEffect, useRef, useState } from 'react';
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
import { toOperationErrorMessage } from '../../services/errors/operationErrors';
import {
  createModel3dItem,
  deleteModel3dItem,
  fetchModel3dGuide,
  fetchModel3dItem,
  fetchModel3dItems,
  updateModel3dItemTitle,
} from '../../services/model3d/model3dApi';
import { model3dFileUrl, model3dPath, type Model3dFileKind } from '../../services/model3d/paths';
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
  hasSeparatedComponents,
  shouldConfirmReplace,
  toCreateErrorAction,
  toGuideFetchErrorMessage,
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
  /** クリップボードに写せなかった文（手でコピーするダイアログを出す） */
  manualCopyText: string | null;
};

const INITIAL_FORM_STATE: FormState = {
  form: INITIAL_SCRIPT_FORM,
  showErrors: false,
  scriptError: null,
  sendError: null,
  notice: null,
  scrollRequest: 0,
  manualCopyText: null,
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

/** プロジェクトの 3D モデルの一覧を取り直す */
function refreshItemsOf(queryClient: QueryClient, projectId: number) {
  return queryClient.invalidateQueries({ queryKey: model3dQueryKeys.items(projectId) });
}

/** 「作る」の変数（送ったときのプロジェクトの ID と本文） */
type CreateVariables = { projectId: number; request: Model3dItemCreateRequest };

/** 名前の変更の変数 */
type RenameVariables = { projectId: number; id: number; title: string };

/** 削除の変数 */
type DeleteVariables = { projectId: number; id: number };

export type Model3dPresenter = {
  /** 3D モデルが無効なプロジェクトのときの表示。有効なら null */
  disabledViewProps: ProjectFeatureViewProps | null;
  viewProps: Model3dViewProps;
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
  // 今のプロジェクト（写し終わったときに、押したときと同じプロジェクトかを確かめるため）
  const projectIdRef = useRef(projectId);
  useEffect(() => {
    projectIdRef.current = projectId;
  }, [projectId]);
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
  // LLM 用の説明は、画面を開いたときに取っておく（押したときに待たずに写すため。Safari は押した操作の直後でないと写させない）。
  // forma-runner の起動中は変わらないため、一度取ったら取り直さない
  const guideQuery = useQuery({
    queryKey: model3dQueryKeys.guide(projectId),
    queryFn: () => fetchModel3dGuide(projectId),
    enabled,
    staleTime: Infinity,
  });
  const item = itemId !== null ? (itemQuery.data ?? null) : null;

  // 読み込みが 403（3D モデルが無効になった）なら、プロジェクトの情報を取り直す（無効の表示に変わる）
  const forbidden =
    isForbiddenError(itemsQuery.error) ||
    isForbiddenError(itemQuery.error) ||
    isForbiddenError(guideQuery.error);
  useEffect(() => {
    if (forbidden) refreshProjectOf(queryClient, projectId);
  }, [forbidden, projectId, queryClient]);

  /** 詳細と一覧に、変わった 3D モデルを反映する（送ったプロジェクトのキャッシュに入れる） */
  function storeItem(sentProjectId: number, updated: Model3dItem) {
    queryClient.setQueryData(model3dQueryKeys.item(sentProjectId, updated.id), updated);
    void refreshItemsOf(queryClient, sentProjectId);
  }

  // 送信の API は、送ったときのプロジェクトの ID を変数に入れて送る。
  // useMutation に渡した設定は、送っている途中でも描き直しのたびに新しいものに置き換わるため、ここにはキャッシュの更新
  // （送ったプロジェクトの ID を使う。画面から外れても行う）だけを置く。画面の移動・入力欄・エラーの表示は
  // mutate の呼び出しごとの callback に置く（画面から外れていれば動かない。プロジェクトを切り替えたら下の reset で外す）
  const createMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, request }: CreateVariables) =>
      createModel3dItem(sentProjectId, request),
    onSuccess: (created, { projectId: sentProjectId }) => storeItem(sentProjectId, created),
    onError: (error, { projectId: sentProjectId }) => {
      // 403（3D モデルが無効になった）は、送ったプロジェクトの情報を取り直す
      if (toCreateErrorAction(error).refetchProject) refreshProjectOf(queryClient, sentProjectId);
    },
  });

  const guideMutation = useMutation({
    // 前もって取れなかった説明を、押したときに取り直す（取れたら上の問い合わせにも入る）
    mutationFn: (sentProjectId: number) =>
      queryClient.fetchQuery({
        queryKey: model3dQueryKeys.guide(sentProjectId),
        queryFn: () => fetchModel3dGuide(sentProjectId),
        staleTime: Infinity,
      }),
    onError: (error, sentProjectId) => {
      if (isForbiddenError(error)) refreshProjectOf(queryClient, sentProjectId);
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, id, title }: RenameVariables) =>
      updateModel3dItemTitle(sentProjectId, id, title),
    onSuccess: (updated, { projectId: sentProjectId }) => storeItem(sentProjectId, updated),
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

  // ほかのプロジェクトへ移ったら（画面は作り直されない）、前のプロジェクトで送っている途中の送信から、この画面を外す。
  // 外した送信の呼び出しごとの callback（画面の移動・表示）は動かない。キャッシュの更新は送ったプロジェクトの ID で行う
  const { reset: resetCreate } = createMutation;
  const { reset: resetGuide } = guideMutation;
  const { reset: resetRename } = renameMutation;
  const { reset: resetDelete } = deleteMutation;
  useEffect(() => {
    return () => {
      resetCreate();
      resetGuide();
      resetRename();
      resetDelete();
    };
  }, [projectId, resetCreate, resetGuide, resetRename, resetDelete]);

  // 送っている途中の状態は、送ったプロジェクトを開いているときだけ出す（切り替えた先では押せる。
  // 切り替えてから上の reset が動くまでの 1 回の描画でも出さないため）
  const creating = createMutation.isPending && createMutation.variables?.projectId === projectId;
  // 前もって取っている間・押して取り直している間は、「LLM 用の説明をコピー」を押せない
  const copyingGuide =
    guideQuery.isFetching || (guideMutation.isPending && guideMutation.variables === projectId);
  const renaming = renameMutation.isPending && renameMutation.variables?.projectId === projectId;
  const deleting = deleteMutation.isPending && deleteMutation.variables?.projectId === projectId;

  const { form } = formState;
  const check = checkScriptForm(form);
  const errors = formState.showErrors ? check.errors : NO_SCRIPT_FORM_ERRORS;

  function submit() {
    if (creating) return;
    if (check.request === null) {
      patchForm({ showErrors: true, notice: null });
      return;
    }
    // 前のエラーは、次に「作る」を押すまで残す（ここで消す）
    patchForm({ showErrors: true, scriptError: null, sendError: null, notice: null });
    const sentProjectId = projectId;
    createMutation.mutate(
      { projectId: sentProjectId, request: check.request },
      {
        onSuccess: (created) => {
          // 入力はそのまま残す（少し直して作り直せるように）
          void navigate(model3dPath(sentProjectId, created.id));
        },
        onError: (error) => {
          const action = toCreateErrorAction(error);
          patchForm({ scriptError: action.scriptError, sendError: action.sendError });
        },
      },
    );
  }

  /**
   * 文をクリップボードに写し、写せたらお知らせを出す。写せなかったら、手でコピーするダイアログを出す。
   * Safari のため、押した処理の中で（ほかの await の前に）呼ぶ
   */
  async function copyToClipboard(text: string, copiedMessage: string) {
    const sentProjectId = projectId;
    let copied = true;
    try {
      await copyText(text);
    } catch {
      copied = false;
    }
    // 写している間にほかのプロジェクトへ移ったら、移った先にお知らせ・ダイアログを出さない
    if (projectIdRef.current !== sentProjectId) return;
    patchForm(
      copied ? { notice: { kind: 'info', text: copiedMessage } } : { manualCopyText: text },
    );
  }

  function copyGuide() {
    if (copyingGuide) return;
    patchForm({ notice: null });
    // 取ってある説明は、待たずにその場で写す
    const guide = guideQuery.data;
    if (guide !== undefined) {
      void copyToClipboard(guide, GUIDE_COPIED_MESSAGE);
      return;
    }
    // 前もって取れなかったときは、取り直してから写す（Safari では手でコピーするダイアログになることがある）
    guideMutation.mutate(projectId, {
      onSuccess: (fetched) => {
        void copyToClipboard(fetched, GUIDE_COPIED_MESSAGE);
      },
      onError: (error) => {
        const text = toGuideFetchErrorMessage(error);
        patchForm({ notice: text ? { kind: 'error', text } : null });
      },
    });
  }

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

  function copyScriptError() {
    const text = formState.scriptError;
    if (text === null) return;
    void copyToClipboard(text, ERROR_COPIED_MESSAGE);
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

  function detail(): Model3dDetailViewProps | null {
    if (!hasItemParam) return null;
    const rename = detailState.rename;
    return {
      status: detailStatus(),
      item: item ? toDetailItem(item, projectId) : null,
      rename: rename ? { ...rename, saving: renaming } : null,
      message: detailState.message,
      confirm: confirmDialog(),
      deleting,
      onReload: () => void itemQuery.refetch(),
      onRenameStart: () => {
        if (item) patchDetail({ rename: { value: item.title, error: null }, message: null });
      },
      onRenameChange: (value) => patchDetail({ rename: { value, error: null } }),
      onRenameSave: () => {
        if (!item || !rename || renaming) return;
        const error = validateModel3dTitle(rename.value);
        if (error) {
          patchDetail({ rename: { ...rename, error } });
          return;
        }
        patchDetail({ message: null });
        saveRename(item.id, rename.value);
      },
      onRenameCancel: () => {
        if (!renaming) patchDetail({ rename: null });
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
        submitting: creating,
        copyingGuide,
        scriptError: formState.scriptError,
        sendError: formState.sendError,
        scrollRequest: formState.scrollRequest,
        onTitleChange: (value) =>
          setFormState((state) => ({ ...state, form: { ...state.form, title: value } })),
        onScriptChange: (value) =>
          setFormState((state) => ({ ...state, form: { ...state.form, script: value } })),
        onSubmit: submit,
        onCopyGuide: copyGuide,
        onCopyScriptError: copyScriptError,
        manualCopyText: formState.manualCopyText,
        onManualCopyClose: () => patchForm({ manualCopyText: null }),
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
          hasWarning: hasSeparatedComponents(summary.components),
        })),
        emptyMessage: EMPTY_ITEMS_MESSAGE,
        onReload: () => void itemsQuery.refetch(),
      },
    },
  };
}
