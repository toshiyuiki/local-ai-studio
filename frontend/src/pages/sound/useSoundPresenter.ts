import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { ProjectFeatureViewProps } from '../../components/ProjectFeatureView';
import { useElapsedNow } from '../../components/generations/useElapsedNow';
import { useProjectOutletContext } from '../../layouts/ProjectLayout/projectOutletContext';
import {
  isForbiddenError,
  isLoadingQuery,
  toLoadErrorMessage,
} from '../../services/errors/loadErrors';
import { toOperationErrorMessage } from '../../services/errors/operationErrors';
import { generationsRefetchInterval } from '../../services/generations/generationStatus';
import { FEATURE_DISABLED_MESSAGE, featureInfo } from '../../services/projects/features';
import { projectQueryKeys } from '../../services/projects/queryKeys';
import {
  cancelSoundGeneration,
  createSoundGeneration,
  deleteSoundGeneration,
  fetchSoundGenerations,
} from '../../services/sound/soundApi';
import { soundQueryKeys } from '../../services/sound/queryKeys';
import type { SoundGeneration, SoundGenerationCreateRequest } from '../../services/sound/types';
import {
  INITIAL_FORM,
  JAPANESE_WARNING,
  NO_ERRORS,
  SECONDS_RANGE,
  SETTINGS_HINT,
  SOUND_PROMPT_EXAMPLES,
  STEPS_RANGE,
  checkSoundForm,
  containsJapanese,
  copyGenerationToForm,
  type SoundForm,
} from './soundForm';
import {
  DELETE_CONFIRM_MESSAGE,
  EMPTY_GENERATIONS_MESSAGE,
  toCreateErrorAction,
  toSoundGenerationItem,
} from './soundGenerationList';
import type { SoundGenerationListStatus } from './SoundGenerationListView';
import { SOUND_LICENSE_NOTICE } from './soundLicense';
import type { SoundViewProps } from './SoundView';

/** 画面の状態（ほかのプロジェクトへ移ったら、まとめて捨てる） */
type SoundUiState = {
  form: SoundForm;
  /** 「生成する」を押したあとか（押すまでは確認の理由を出さない） */
  showErrors: boolean;
  /** 入力欄の上に出す送信のエラー */
  sendError: string | null;
  /** 一覧の上に出すエラー（取り消し・削除の失敗） */
  listMessage: string | null;
  /** 削除の確認をしている生成 */
  deleting: SoundGeneration | null;
  /** 入力欄までスクロールする合図（「同じ設定で入力」のたびに増やす） */
  scrollRequest: number;
};

const INITIAL_UI: SoundUiState = {
  form: INITIAL_FORM,
  showErrors: false,
  sendError: null,
  listMessage: null,
  deleting: null,
  scrollRequest: 0,
};

/** プロジェクトの情報を取り直す（効果音の有効・無効が変わったとき） */
function refreshProject(queryClient: QueryClient, projectId: number) {
  void queryClient.invalidateQueries({ queryKey: projectQueryKeys.detail(projectId) });
}

/** 生成の一覧を取り直す */
function refreshGenerationsOf(queryClient: QueryClient, projectId: number) {
  return queryClient.invalidateQueries({ queryKey: soundQueryKeys.generations(projectId) });
}

/** 生成の作成で送る値（送ったときのプロジェクトの ID を入れる） */
type CreateVariables = { projectId: number; request: SoundGenerationCreateRequest };

/** 取り消し・削除で送る値（送ったときのプロジェクトの ID を入れる） */
type GenerationVariables = { projectId: number; id: number };

export type SoundPresenter = {
  /** 効果音が無効なプロジェクトのときの表示。有効なら null */
  disabledViewProps: ProjectFeatureViewProps | null;
  viewProps: SoundViewProps;
};

// 効果音の画面の Presenter（19_screen_sound.md の「3.」）。
// 入力欄（確認・例・日本語の注意・送信）と、生成の一覧（2 秒ごとの取り直し・経過時間・取り消し・削除・同じ設定で入力）を扱う。
// 作りは画像生成の画面（pages/images/useImagesPresenter.ts）と同じ。
// 画面での確認は表示のためだけで、メンバー・機能の許可・生成の持ち主はサーバーが確かめる
export function useSoundPresenter(): SoundPresenter {
  const { project } = useProjectOutletContext();
  const projectId = project.id;
  const enabled = project.features.sound;
  const queryClient = useQueryClient();

  const [ui, setUi] = useState<SoundUiState>(INITIAL_UI);
  const { form } = ui;

  /** 画面の状態の一部を変える */
  function patchUi(patch: Partial<SoundUiState>) {
    setUi((state) => ({ ...state, ...patch }));
  }

  /** 入力欄の一部を変える */
  function patchForm(patch: Partial<SoundForm>) {
    setUi((state) => ({ ...state, form: { ...state.form, ...patch } }));
  }

  // ほかのプロジェクトへ移ったら、入力・メッセージを捨てる
  const [scopeProjectId, setScopeProjectId] = useState(projectId);
  if (scopeProjectId !== projectId) {
    setScopeProjectId(projectId);
    setUi(INITIAL_UI);
  }

  const generationsQuery = useQuery({
    queryKey: soundQueryKeys.generations(projectId),
    queryFn: () => fetchSoundGenerations(projectId),
    enabled,
    // 待ち・生成中の生成がある間だけ、2 秒ごとに取り直す（画面を離れれば止まる。エラーの間は止める）
    refetchInterval: (query) => generationsRefetchInterval(query.state),
  });
  const generations = generationsQuery.data ?? [];

  // 読み込みが 403（効果音が無効になった）なら、プロジェクトの情報を取り直す（無効の表示に変わる）
  const forbidden = isForbiddenError(generationsQuery.error);
  useEffect(() => {
    if (forbidden) refreshProject(queryClient, projectId);
  }, [forbidden, projectId, queryClient]);

  // 生成中の生成がある間、経過時間を 1 秒ごとに数え直す
  const now = useElapsedNow(generationsQuery.data);

  // 送信の API は、送ったときのプロジェクトの ID を変数に入れて送る（3D モデルの画面と同じ作り。14_screen_image.md）。
  // useMutation に渡した設定は、送っている途中でも描き直しのたびに新しいものに置き換わるため、ここには取り直し
  // （送ったプロジェクトの ID を使う。画面から外れても行う）だけを置く。エラーの表示などは
  // mutate の呼び出しごとの callback に置く（画面から外れていれば動かない。プロジェクトを切り替えたら下の reset で外す）
  const createMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, request }: CreateVariables) =>
      createSoundGeneration(sentProjectId, request),
    // 入力はそのまま残す（少し変えて続けて生成できるように）
    onSuccess: (_, { projectId: sentProjectId }) =>
      refreshGenerationsOf(queryClient, sentProjectId),
    onError: (error, { projectId: sentProjectId }) => {
      // 403（効果音が無効になった）は、送ったプロジェクトの情報を取り直す
      if (toCreateErrorAction(error).refetchProject) refreshProject(queryClient, sentProjectId);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, id }: GenerationVariables) =>
      cancelSoundGeneration(sentProjectId, id),
    onSuccess: (_, { projectId: sentProjectId }) =>
      refreshGenerationsOf(queryClient, sentProjectId),
    // 409（すでに終わっていた）などは、今の一覧を取り直す（文言は呼び出しごとの callback で出す）
    onError: (_, { projectId: sentProjectId }) => {
      void refreshGenerationsOf(queryClient, sentProjectId);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, id }: GenerationVariables) =>
      deleteSoundGeneration(sentProjectId, id),
    onSuccess: (_, { projectId: sentProjectId }) =>
      refreshGenerationsOf(queryClient, sentProjectId),
    onError: (_, { projectId: sentProjectId }) => {
      void refreshGenerationsOf(queryClient, sentProjectId);
    },
  });

  // ほかのプロジェクトへ移ったら（画面は作り直されない）、前のプロジェクトで送っている途中の送信から、この画面を外す。
  // 外した送信の呼び出しごとの callback（エラーの表示など）は動かない。取り直しは送ったプロジェクトの ID で行う
  const { reset: resetCreate } = createMutation;
  const { reset: resetCancel } = cancelMutation;
  const { reset: resetDelete } = deleteMutation;
  useEffect(() => {
    return () => {
      resetCreate();
      resetCancel();
      resetDelete();
    };
  }, [projectId, resetCreate, resetCancel, resetDelete]);

  // 送っている途中の状態は、送ったプロジェクトを開いているときだけ出す（切り替えた先では押せる。
  // 切り替えてから上の reset が動くまでの 1 回の描画でも出さないため）
  const creating = createMutation.isPending && createMutation.variables?.projectId === projectId;
  const canceling = cancelMutation.isPending && cancelMutation.variables?.projectId === projectId;
  const deletingNow = deleteMutation.isPending && deleteMutation.variables?.projectId === projectId;

  const check = checkSoundForm(form);
  const errors = ui.showErrors ? check.errors : NO_ERRORS;

  function submit() {
    if (creating) return;
    if (check.request === null) {
      patchUi({ showErrors: true });
      return;
    }
    patchUi({ showErrors: true, sendError: null });
    createMutation.mutate(
      { projectId, request: check.request },
      { onError: (error) => patchUi({ sendError: toCreateErrorAction(error).message }) },
    );
  }

  function cancel(id: number) {
    if (canceling) return;
    patchUi({ listMessage: null });
    cancelMutation.mutate(
      { projectId, id },
      {
        // 409（すでに終わっていた）などは、API のメッセージを出す
        onError: (error) => patchUi({ listMessage: toOperationErrorMessage(error, '取り消し') }),
      },
    );
  }

  function confirmDelete(id: number) {
    if (deletingNow) return;
    deleteMutation.mutate(
      { projectId, id },
      {
        onError: (error) => patchUi({ listMessage: toOperationErrorMessage(error, '削除') }),
        onSettled: () => patchUi({ deleting: null }),
      },
    );
  }

  function reuse(generationId: number) {
    const generation = generations.find((g) => g.id === generationId);
    if (!generation) return;
    setUi((state) => ({
      ...state,
      form: copyGenerationToForm(generation),
      sendError: null,
      scrollRequest: state.scrollRequest + 1,
    }));
  }

  function listStatus(): SoundGenerationListStatus | null {
    if (isLoadingQuery(generationsQuery)) return { kind: 'loading' };
    if (generationsQuery.isError) {
      return { kind: 'error', message: toLoadErrorMessage(generationsQuery.error, '生成の一覧') };
    }
    return null;
  }

  const busyId = canceling
    ? (cancelMutation.variables?.id ?? null)
    : deletingNow
      ? (deleteMutation.variables?.id ?? null)
      : null;
  const deleting = ui.deleting;
  const title = featureInfo('sound').label;

  return {
    disabledViewProps: enabled ? null : { title, message: FEATURE_DISABLED_MESSAGE },
    viewProps: {
      title,
      form: {
        sendError: ui.sendError,
        values: form,
        examples: SOUND_PROMPT_EXAMPLES,
        warnings: {
          prompt: containsJapanese(form.prompt) ? JAPANESE_WARNING : null,
          negativePrompt: containsJapanese(form.negativePrompt) ? JAPANESE_WARNING : null,
        },
        errors,
        secondsRange: SECONDS_RANGE,
        stepsRange: STEPS_RANGE,
        hint: SETTINGS_HINT,
        submitting: creating,
        scrollRequest: ui.scrollRequest,
        onFieldChange: (field, value) => patchForm({ [field]: value }),
        // 例は今の入力を置き換える
        onExampleSelect: (example) => patchForm({ prompt: example }),
        onSubmit: submit,
      },
      list: {
        status: listStatus(),
        items: generations.map((generation) => toSoundGenerationItem(generation, projectId, now)),
        message: ui.listMessage,
        busyId,
        emptyMessage: EMPTY_GENERATIONS_MESSAGE,
        onReload: () => void generationsQuery.refetch(),
        onCancel: cancel,
        onReuse: reuse,
        onDelete: (id) => {
          const generation = generations.find((g) => g.id === id);
          if (!generation) return;
          patchUi({ listMessage: null, deleting: generation });
        },
        confirm: deleting
          ? {
              title: '生成を削除する',
              message: DELETE_CONFIRM_MESSAGE,
              confirmLabel: '削除する',
              danger: true,
              busy: deletingNow,
              onConfirm: () => confirmDelete(deleting.id),
              onCancel: () => {
                if (!deletingNow) patchUi({ deleting: null });
              },
            }
          : null,
      },
      license: SOUND_LICENSE_NOTICE,
    },
  };
}
