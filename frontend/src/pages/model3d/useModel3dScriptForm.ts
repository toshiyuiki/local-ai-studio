import { useEffect, useRef, useState } from 'react';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { copyText } from '../../services/clipboard/clipboard';
import { isForbiddenError } from '../../services/errors/loadErrors';
import { createModel3dItem, fetchModel3dGuide } from '../../services/model3d/model3dApi';
import { model3dPath } from '../../services/model3d/paths';
import { model3dQueryKeys } from '../../services/model3d/queryKeys';
import type { Model3dItem, Model3dItemCreateRequest } from '../../services/model3d/types';
import type { Model3dNotice, Model3dScriptFormViewProps } from './Model3dScriptFormView';
import {
  ERROR_COPIED_MESSAGE,
  GUIDE_COPIED_MESSAGE,
  INITIAL_SCRIPT_FORM,
  NO_SCRIPT_FORM_ERRORS,
  SCRIPT_HELP,
  checkScriptForm,
  formatScriptLength,
  toCreateErrorAction,
  toGuideFetchErrorMessage,
  type ScriptForm,
} from './model3dModel';
import {
  refreshProjectOf,
  storeItemOf,
  useResetMutationOnProjectChange,
  type Model3dSectionArgs,
} from './model3dPresenterShared';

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

/**
 * LLM 用の説明の問い合わせの設定（画面を開いたときに取るのと、押したときに取り直すので共通）。
 * forma-runner の起動中は変わらないため、一度取ったら取り直さない
 */
function guideQueryOptions(projectId: number) {
  return queryOptions({
    queryKey: model3dQueryKeys.guide(projectId),
    queryFn: () => fetchModel3dGuide(projectId),
    staleTime: Infinity,
  });
}

/** 「作る」の変数（送ったときのプロジェクトの ID と本文） */
type CreateVariables = { projectId: number; request: Model3dItemCreateRequest };

export type Model3dScriptFormSection = {
  viewProps: Model3dScriptFormViewProps;
  /** 今の入力（詳細の「台本を入力欄に写す」で、確認するかを決めるため） */
  form: ScriptForm;
  /** 3D モデルの名前と台本を、台本の区画に写し、区画までスクロールする */
  copyItemToForm: (source: Model3dItem) => void;
  /** LLM 用の説明の読み込みが 403 か（画面の Presenter がプロジェクトの情報を取り直す） */
  loadForbidden: boolean;
};

// 3D モデルの画面の台本の区画のフック（18_screen_model3d.md の「3.」「7.」「8.」の「台本の区画」）。
// 入力の確認・作る・LLM 用の説明の取得とコピー・エラーのコピー・手でコピーするダイアログを扱う。画面の Presenter からだけ呼ぶ
export function useModel3dScriptForm({
  projectId,
  enabled,
}: Model3dSectionArgs): Model3dScriptFormSection {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [formState, setFormState] = useState<FormState>(INITIAL_FORM_STATE);
  function patchForm(patch: Partial<FormState>) {
    setFormState((state) => ({ ...state, ...patch }));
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

  // LLM 用の説明は、画面を開いたときに取っておく（押したときに待たずに写すため。Safari は押した操作の直後でないと写させない）
  const guideQuery = useQuery({ ...guideQueryOptions(projectId), enabled });

  // 送信の API は、送ったときのプロジェクトの ID を変数に入れて送る。
  // useMutation に渡した設定は、送っている途中でも描き直しのたびに新しいものに置き換わるため、ここにはキャッシュの更新
  // （送ったプロジェクトの ID を使う。画面から外れても行う）だけを置く。画面の移動・入力欄・エラーの表示は
  // mutate の呼び出しごとの callback に置く（画面から外れていれば動かない。プロジェクトを切り替えたら下の reset で外す）
  const createMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, request }: CreateVariables) =>
      createModel3dItem(sentProjectId, request),
    onSuccess: (created, { projectId: sentProjectId }) =>
      storeItemOf(queryClient, sentProjectId, created),
    onError: (error, { projectId: sentProjectId }) => {
      // 403（3D モデルが無効になった）は、送ったプロジェクトの情報を取り直す
      if (toCreateErrorAction(error).refetchProject) refreshProjectOf(queryClient, sentProjectId);
    },
  });

  const guideMutation = useMutation({
    // 前もって取れなかった説明を、押したときに取り直す（取れたら上の問い合わせにも入る）。
    // fetchQuery は TanStack Query 5.107 で非推奨（18_screen_model3d.md の「8.」の実装の注。次の大きな版で置き換える）
    mutationFn: (sentProjectId: number) => queryClient.fetchQuery(guideQueryOptions(sentProjectId)),
    onError: (error, sentProjectId) => {
      if (isForbiddenError(error)) refreshProjectOf(queryClient, sentProjectId);
    },
  });

  useResetMutationOnProjectChange(projectId, createMutation.reset);
  useResetMutationOnProjectChange(projectId, guideMutation.reset);

  // 送っている途中の状態は、送ったプロジェクトを開いているときだけ出す（切り替えた先では押せる。
  // 切り替えてから上の reset が動くまでの 1 回の描画でも出さないため）
  const creating = createMutation.isPending && createMutation.variables?.projectId === projectId;
  // 前もって取っている間・押して取り直している間は、「LLM 用の説明をコピー」を押せない
  const copyingGuide =
    guideQuery.isFetching || (guideMutation.isPending && guideMutation.variables === projectId);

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

  function copyScriptError() {
    const text = formState.scriptError;
    if (text === null) return;
    void copyToClipboard(text, ERROR_COPIED_MESSAGE);
  }

  function copyItemToForm(source: Model3dItem) {
    setFormState((state) => ({
      ...state,
      form: { title: source.title, script: source.script },
      scrollRequest: state.scrollRequest + 1,
    }));
  }

  return {
    viewProps: {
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
    form,
    copyItemToForm,
    loadForbidden: isForbiddenError(guideQuery.error),
  };
}
