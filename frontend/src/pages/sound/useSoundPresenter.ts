import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { ProjectFeatureViewProps } from '../../components/ProjectFeatureView';
import { useProjectOutletContext } from '../../layouts/ProjectLayout/projectOutletContext';
import {
  isForbiddenError,
  isLoadingQuery,
  toLoadErrorMessage,
} from '../../services/errors/loadErrors';
import { toOperationErrorMessage } from '../../services/errors/operationErrors';
import {
  ELAPSED_TICK_MS,
  GENERATIONS_POLL_INTERVAL_MS,
  hasInProgressGenerations,
  hasRunningGenerations,
} from '../../services/generations/generationStatus';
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
  SECONDS_OPTIONS,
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
    // 待ち・生成中の生成がある間だけ、2 秒ごとに取り直す（画面を離れれば止まる）。
    // 読み込みのエラーの間は止める（「再読み込み」で取り直す）
    refetchInterval: (query) =>
      query.state.status !== 'error' && hasInProgressGenerations(query.state.data)
        ? GENERATIONS_POLL_INTERVAL_MS
        : false,
  });
  const generations = generationsQuery.data ?? [];

  // 読み込みが 403（効果音が無効になった）なら、プロジェクトの情報を取り直す（無効の表示に変わる）
  const forbidden = isForbiddenError(generationsQuery.error);
  useEffect(() => {
    if (forbidden) refreshProject(queryClient, projectId);
  }, [forbidden, projectId, queryClient]);

  // 生成中の生成がある間、経過時間を 1 秒ごとに数え直す
  const [now, setNow] = useState(() => Date.now());
  const running = hasRunningGenerations(generationsQuery.data);
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    // 生成中になったときに、すぐ今の時刻にする（止まっていた間の時刻を使わないため）
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, ELAPSED_TICK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [running]);

  /** 生成の一覧を取り直す */
  function refreshGenerations() {
    return queryClient.invalidateQueries({ queryKey: soundQueryKeys.generations(projectId) });
  }

  const createMutation = useMutation({
    mutationFn: (request: SoundGenerationCreateRequest) =>
      createSoundGeneration(projectId, request),
    onSuccess: async () => {
      // 入力はそのまま残す（少し変えて続けて生成できるように）
      await refreshGenerations();
    },
    onError: (error) => {
      const action = toCreateErrorAction(error);
      patchUi({ sendError: action.message });
      if (action.refetchProject) refreshProject(queryClient, projectId);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (generationId: number) => cancelSoundGeneration(projectId, generationId),
    onSuccess: async () => {
      await refreshGenerations();
    },
    onError: (error) => {
      // 409（すでに終わっていた）などは、API のメッセージを出し、今の一覧を取り直す
      patchUi({ listMessage: toOperationErrorMessage(error, '取り消し') });
      void refreshGenerations();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (generationId: number) => deleteSoundGeneration(projectId, generationId),
    onSuccess: async () => {
      await refreshGenerations();
    },
    onError: (error) => {
      patchUi({ listMessage: toOperationErrorMessage(error, '削除') });
      void refreshGenerations();
    },
    onSettled: () => patchUi({ deleting: null }),
  });

  const check = checkSoundForm(form);
  const errors = ui.showErrors ? check.errors : NO_ERRORS;

  function submit() {
    if (createMutation.isPending) return;
    if (check.request === null) {
      patchUi({ showErrors: true });
      return;
    }
    patchUi({ showErrors: true, sendError: null });
    createMutation.mutate(check.request);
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

  const busyId = cancelMutation.isPending
    ? (cancelMutation.variables ?? null)
    : deleteMutation.isPending
      ? (deleteMutation.variables ?? null)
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
        secondsOptions: SECONDS_OPTIONS,
        errors,
        stepsRange: STEPS_RANGE,
        hint: SETTINGS_HINT,
        submitting: createMutation.isPending,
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
        onCancel: (id) => {
          if (cancelMutation.isPending) return;
          patchUi({ listMessage: null });
          cancelMutation.mutate(id);
        },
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
              busy: deleteMutation.isPending,
              onConfirm: () => {
                if (!deleteMutation.isPending) deleteMutation.mutate(deleting.id);
              },
              onCancel: () => {
                if (!deleteMutation.isPending) patchUi({ deleting: null });
              },
            }
          : null,
      },
      license: SOUND_LICENSE_NOTICE,
    },
  };
}
