import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { ProjectFeatureViewProps } from '../../components/ProjectFeatureView';
import {
  useGenerationList,
  type GenerationListApi,
} from '../../components/generations/useGenerationList';
import { useProjectOutletContext } from '../../layouts/ProjectLayout/projectOutletContext';
import { isForbiddenError } from '../../services/errors/loadErrors';
import { FEATURE_DISABLED_MESSAGE, featureInfo } from '../../services/projects/features';
import { projectQueryKeys } from '../../services/projects/queryKeys';
import { voiceQueryKeys } from '../../services/voice/queryKeys';
import type {
  VoiceGeneration,
  VoiceGenerationCreateRequest,
  VoiceInfo,
} from '../../services/voice/types';
import {
  cancelVoiceGeneration,
  createVoiceGeneration,
  deleteVoiceGeneration,
  fetchVoiceGenerations,
  fetchVoices,
} from '../../services/voice/voiceApi';
import type { VoiceViewProps } from './VoiceView';
import {
  INITIAL_FORM,
  NO_ERRORS,
  NUMBER_NOTES,
  PITCH_RANGE,
  SETTINGS_HINT,
  SPEED_RANGE,
  STYLE_WEIGHT_RANGE,
  TENTHS_STEP,
  TEXT_NOTE,
  changeVoice,
  checkVoiceForm,
  copyGenerationToForm,
  formatTextLength,
  toVoiceSelectState,
  withDefaultVoice,
  type VoiceForm,
} from './voiceForm';
import {
  DELETE_CONFIRM_MESSAGE,
  EMPTY_GENERATIONS_MESSAGE,
  toCreateErrorAction,
  toVoiceGenerationItem,
} from './voiceGenerationList';
import { VOICE_LICENSE_NOTICE } from './voiceLicense';

/** 画面の状態（ほかのプロジェクトへ移ったら、まとめて捨てる。一覧の上のエラー・削除の確認は useGenerationList が持つ） */
type VoiceUiState = {
  form: VoiceForm;
  /** 「生成する」を押したあとか（押すまでは確認の理由を出さない） */
  showErrors: boolean;
  /** 入力欄の上に出す送信のエラー */
  sendError: string | null;
  /** 入力欄までスクロールする合図（「同じ設定で入力」のたびに増やす） */
  scrollRequest: number;
};

const INITIAL_UI: VoiceUiState = {
  form: INITIAL_FORM,
  showErrors: false,
  sendError: null,
  scrollRequest: 0,
};

/** 生成の一覧の API（components/generations/useGenerationList.ts に渡す） */
const VOICE_GENERATION_LIST_API: GenerationListApi<VoiceGeneration> = {
  queryKey: voiceQueryKeys.generations,
  fetchList: fetchVoiceGenerations,
  cancel: cancelVoiceGeneration,
  remove: deleteVoiceGeneration,
};

/** 声の一覧を読めていないときに使う、空の一覧（描画のたびに新しい配列を作らないため） */
const NO_VOICES: VoiceInfo[] = [];

/** プロジェクトの情報を取り直す（ボイスの有効・無効が変わったとき） */
function refreshProject(queryClient: QueryClient, projectId: number) {
  void queryClient.invalidateQueries({ queryKey: projectQueryKeys.detail(projectId) });
}

/** 生成の一覧を取り直す */
function refreshGenerationsOf(queryClient: QueryClient, projectId: number) {
  return queryClient.invalidateQueries({ queryKey: voiceQueryKeys.generations(projectId) });
}

/** 声の一覧を取り直す（作成で 400（声・スタイルがない）が返ったとき） */
function refreshVoicesOf(queryClient: QueryClient, projectId: number) {
  return queryClient.invalidateQueries({ queryKey: voiceQueryKeys.voices(projectId) });
}

/** 生成の作成で送る値（送ったときのプロジェクトの ID を入れる） */
type CreateVariables = { projectId: number; request: VoiceGenerationCreateRequest };

export type VoicePresenter = {
  /** ボイスが無効なプロジェクトのときの表示。有効なら null */
  disabledViewProps: ProjectFeatureViewProps | null;
  viewProps: VoiceViewProps;
};

// ボイスの画面の Presenter（1A_screen_voice.md の「3.」）。
// 入力欄（確認・声とスタイルの選択・送信）と、声の一覧（開いたとき・再読み込み・400 のときだけ読む）を扱う。
// 生成の一覧（2 秒ごとの取り直し・経過時間・取り消し・削除）は画像生成・効果音と共通
// （components/generations/useGenerationList.ts）で、「同じ設定で入力」で入力欄に写すのはここで行う。
// 作りは効果音の画面（pages/sound/useSoundPresenter.ts）と同じ。
// 画面での確認は表示のためだけで、メンバー・機能の許可・声の有無・生成の持ち主はサーバーが確かめる
export function useVoicePresenter(): VoicePresenter {
  const { project } = useProjectOutletContext();
  const projectId = project.id;
  const enabled = project.features.voice;
  const queryClient = useQueryClient();

  const [ui, setUi] = useState<VoiceUiState>(INITIAL_UI);

  // ほかのプロジェクトへ移ったら、入力・メッセージを捨てる
  const [scopeProjectId, setScopeProjectId] = useState(projectId);
  if (scopeProjectId !== projectId) {
    setScopeProjectId(projectId);
    setUi(INITIAL_UI);
  }

  // 声の一覧は、画面を開いたとき・「再読み込み」・作成で 400 が返ったときだけ読む（2 秒ごとには読まない）
  const voicesQuery = useQuery({
    queryKey: voiceQueryKeys.voices(projectId),
    queryFn: () => fetchVoices(projectId),
    enabled,
    refetchOnReconnect: false,
  });
  const voices = voicesQuery.data ?? NO_VOICES;

  const { generationsQuery, listViewProps } = useGenerationList({
    projectId,
    enabled,
    api: VOICE_GENERATION_LIST_API,
    toItem: toVoiceGenerationItem,
    emptyMessage: EMPTY_GENERATIONS_MESSAGE,
    deleteConfirmMessage: DELETE_CONFIRM_MESSAGE,
    // 「同じ設定で入力」は、入力欄に写して入力欄までスクロールする
    onReuse: (generation) =>
      setUi((state) => ({
        ...state,
        form: copyGenerationToForm(generation),
        sendError: null,
        scrollRequest: state.scrollRequest + 1,
      })),
  });

  // 入力欄（声をまだ選んでいなければ、一覧の最初の声とそのスタイルを選んだものとして扱う）
  const form = withDefaultVoice(ui.form, voices);

  /** 画面の状態の一部を変える */
  function patchUi(patch: Partial<VoiceUiState>) {
    setUi((state) => ({ ...state, ...patch }));
  }

  /** 入力欄の一部を変える（最初の声を選んだものとして扱ってから変える） */
  function patchForm(patch: Partial<VoiceForm>) {
    setUi((state) => ({ ...state, form: { ...withDefaultVoice(state.form, voices), ...patch } }));
  }

  // 読み込みが 403（ボイスが無効になった）なら、プロジェクトの情報を取り直す（無効の表示に変わる）
  const forbidden = isForbiddenError(generationsQuery.error) || isForbiddenError(voicesQuery.error);
  useEffect(() => {
    if (forbidden) refreshProject(queryClient, projectId);
  }, [forbidden, projectId, queryClient]);

  // 送信の API は、送ったときのプロジェクトの ID を変数に入れて送る（効果音の画面と同じ作り）。
  // ここには取り直し（送ったプロジェクトの ID を使う。画面から外れても行う）だけを置き、
  // エラーの表示などは mutate の呼び出しごとの callback に置く
  const createMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, request }: CreateVariables) =>
      createVoiceGeneration(sentProjectId, request),
    // 入力はそのまま残す（少し変えて続けて生成できるように）
    onSuccess: (_, { projectId: sentProjectId }) =>
      refreshGenerationsOf(queryClient, sentProjectId),
    onError: (error, { projectId: sentProjectId }) => {
      const action = toCreateErrorAction(error);
      // 403（ボイスが無効になった）は、送ったプロジェクトの情報を取り直す
      if (action.refetchProject) refreshProject(queryClient, sentProjectId);
      // 400（声・スタイルがない）は、声の一覧を取り直す
      if (action.refetchVoices) void refreshVoicesOf(queryClient, sentProjectId);
    },
  });

  // ほかのプロジェクトへ移ったら（画面は作り直されない）、前のプロジェクトで送っている途中の送信から、この画面を外す
  const { reset: resetCreate } = createMutation;
  useEffect(() => {
    return () => resetCreate();
  }, [projectId, resetCreate]);

  // 送っている途中の状態は、送ったプロジェクトを開いているときだけ出す
  const creating = createMutation.isPending && createMutation.variables?.projectId === projectId;

  const check = checkVoiceForm(form);
  const errors = ui.showErrors ? check.errors : NO_ERRORS;

  const select = toVoiceSelectState(voicesQuery, voices, form);
  // 声の一覧を読めていない（読み込み中・声がない・エラー）間と、送っている間は「生成する」を押せない
  const canSubmit = select.kind === 'ready' && !creating;

  function submit() {
    if (!canSubmit) return;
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

  const title = featureInfo('voice').label;

  return {
    disabledViewProps: enabled ? null : { title, message: FEATURE_DISABLED_MESSAGE },
    viewProps: {
      title,
      form: {
        sendError: ui.sendError,
        values: form,
        textLength: formatTextLength(form.text),
        textNote: TEXT_NOTE,
        errors,
        voiceSelect: select,
        numbers: {
          speed: { ...SPEED_RANGE, note: NUMBER_NOTES.speed },
          styleWeight: { ...STYLE_WEIGHT_RANGE, note: NUMBER_NOTES.styleWeight },
          pitch: { ...PITCH_RANGE, note: NUMBER_NOTES.pitch },
        },
        step: TENTHS_STEP,
        hint: SETTINGS_HINT,
        canSubmit,
        scrollRequest: ui.scrollRequest,
        onFieldChange: (field, value) => patchForm({ [field]: value }),
        onVoiceChange: (voice) =>
          setUi((state) => ({
            ...state,
            form: changeVoice(withDefaultVoice(state.form, voices), voice, voices),
          })),
        onReloadVoices: () => void voicesQuery.refetch(),
        onSubmit: submit,
      },
      list: listViewProps,
      license: VOICE_LICENSE_NOTICE,
    },
  };
}
