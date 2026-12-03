import { useEffect, useRef, useState } from 'react';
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
  cancelImageGeneration,
  createImageGeneration,
  deleteImageGeneration,
  fetchImageGenerations,
} from '../../services/images/imagesApi';
import { imageQueryKeys } from '../../services/images/queryKeys';
import type { ImageGeneration, ImageGenerationCreateRequest } from '../../services/images/types';
import { FEATURE_DISABLED_MESSAGE, featureInfo } from '../../services/projects/features';
import { projectQueryKeys } from '../../services/projects/queryKeys';
import {
  BATCH_SIZE_OPTIONS,
  IMAGE_FORM_RANGES,
  INITIAL_FORM,
  INITIAL_LORA_STRENGTH,
  NO_ERRORS,
  NO_IMAGE_MODEL_MESSAGE,
  SAMPLER_OPTIONS,
  SETTINGS_HINT,
  SIZE_OPTIONS,
  UNAVAILABLE_SETTINGS_NOTICE,
  canAddLora,
  checkImageForm,
  copyGenerationToForm,
  loraOptionsForRow,
  nextLoraName,
  pruneForm,
  resolveModel,
  type ImageForm,
  type LoraRow,
} from './imageGenerationForm';
import {
  DELETE_CONFIRM_MESSAGE,
  ELAPSED_TICK_MS,
  EMPTY_GENERATIONS_MESSAGE,
  GENERATIONS_POLL_INTERVAL_MS,
  hasInProgressGenerations,
  hasRunningGenerations,
  toCreateErrorAction,
  toGenerationItem,
} from './imageGenerationList';
import type { GenerationListStatus } from './ImageGenerationListView';
import type { ImagesViewProps } from './ImagesView';

/** 画面の状態（ほかのプロジェクトへ移ったら、まとめて捨てる） */
type ImagesUiState = {
  form: ImageForm;
  /** 「生成する」を押したあとか（押すまでは確認の理由を出さない） */
  showErrors: boolean;
  /** 入力欄の上に出す送信のエラー */
  sendError: string | null;
  /** 入力欄の上に出すお知らせ（「同じ設定で入力」で写さなかったものがあるとき） */
  notice: string | null;
  /** 一覧の上に出すエラー（取り消し・削除の失敗） */
  listMessage: string | null;
  /** 削除の確認をしている生成 */
  deleting: ImageGeneration | null;
  /** 入力欄までスクロールする合図（「同じ設定で入力」のたびに増やす） */
  scrollRequest: number;
};

const INITIAL_UI: ImagesUiState = {
  form: INITIAL_FORM,
  showErrors: false,
  sendError: null,
  notice: null,
  listMessage: null,
  deleting: null,
  scrollRequest: 0,
};

/** プロジェクトの情報を取り直す（選択肢・画像生成の有効・無効が変わったとき） */
function refreshProject(queryClient: QueryClient, projectId: number) {
  void queryClient.invalidateQueries({ queryKey: projectQueryKeys.detail(projectId) });
}

export type ImagesPresenter = {
  /** 画像生成が無効なプロジェクトのときの表示。有効なら null */
  disabledViewProps: ProjectFeatureViewProps | null;
  viewProps: ImagesViewProps;
};

// 画像生成の画面の Presenter（14_screen_image.md の「3.」）。
// 入力欄（確認・送信）と、生成の一覧（2 秒ごとの取り直し・経過時間・取り消し・削除・同じ設定で入力）を扱う。
// 画面での確認は表示のためだけで、メンバー・機能・モデル・LoRA の許可・生成の持ち主はサーバーが確かめる
export function useImagesPresenter(): ImagesPresenter {
  const { project } = useProjectOutletContext();
  const projectId = project.id;
  const enabled = project.features.image;
  const models = project.image_models;
  const loras = project.loras;
  const queryClient = useQueryClient();

  const [ui, setUi] = useState<ImagesUiState>(INITIAL_UI);
  const { form } = ui;

  /** 画面の状態の一部を変える */
  function patchUi(patch: Partial<ImagesUiState>) {
    setUi((state) => ({ ...state, ...patch }));
  }

  // ほかのプロジェクトへ移ったら、入力・メッセージを捨てる
  const [scopeProjectId, setScopeProjectId] = useState(projectId);
  if (scopeProjectId !== projectId) {
    setScopeProjectId(projectId);
    setUi(INITIAL_UI);
  }

  // プロジェクトの情報を取り直して選択肢が変わったら、消えた LoRA の行を外し、消えたモデルの選択をやめる
  const [seenOptions, setSeenOptions] = useState({ models, loras });
  if (seenOptions.models !== models || seenOptions.loras !== loras) {
    setSeenOptions({ models, loras });
    setUi((state) => ({ ...state, form: pruneForm(state.form, models, loras) }));
  }

  // LoRA の行の key（追加した順の番号。操作のときだけ使う）
  const loraKeyRef = useRef(0);
  const nextLoraKey = () => ++loraKeyRef.current;

  const generationsQuery = useQuery({
    queryKey: imageQueryKeys.generations(projectId),
    queryFn: () => fetchImageGenerations(projectId),
    enabled,
    // 待ち・生成中の生成がある間だけ、2 秒ごとに取り直す（画面を離れれば止まる）。
    // 読み込みのエラーの間は止める（「再読み込み」で取り直す）
    refetchInterval: (query) =>
      query.state.status !== 'error' && hasInProgressGenerations(query.state.data)
        ? GENERATIONS_POLL_INTERVAL_MS
        : false,
  });
  const generations = generationsQuery.data ?? [];

  // 読み込みが 403（画像生成が無効になった）なら、プロジェクトの情報を取り直す（無効の表示に変わる）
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
    return queryClient.invalidateQueries({ queryKey: imageQueryKeys.generations(projectId) });
  }

  const createMutation = useMutation({
    mutationFn: (request: ImageGenerationCreateRequest) =>
      createImageGeneration(projectId, request),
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
    mutationFn: (generationId: number) => cancelImageGeneration(projectId, generationId),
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
    mutationFn: (generationId: number) => deleteImageGeneration(projectId, generationId),
    onSuccess: async () => {
      await refreshGenerations();
    },
    onError: (error) => {
      patchUi({ listMessage: toOperationErrorMessage(error, '削除') });
      void refreshGenerations();
    },
    onSettled: () => patchUi({ deleting: null }),
  });

  const model = resolveModel(models, form.model);
  const check = model !== null ? checkImageForm(form, model) : null;
  const errors = ui.showErrors && check ? check.errors : NO_ERRORS;

  function submit() {
    if (createMutation.isPending || check === null) return;
    if (check.request === null) {
      patchUi({ showErrors: true });
      return;
    }
    patchUi({ showErrors: true, sendError: null, notice: null });
    createMutation.mutate(check.request);
  }

  /** LoRA の行を変える */
  function updateLoras(update: (rows: LoraRow[]) => LoraRow[]) {
    setUi((state) => ({ ...state, form: { ...state.form, loras: update(state.form.loras) } }));
  }

  function addLora() {
    const name = nextLoraName(loras, form.loras);
    if (name === null || !canAddLora(loras, form.loras)) return;
    const key = nextLoraKey();
    updateLoras((rows) => [...rows, { key, name, strength: INITIAL_LORA_STRENGTH }]);
  }

  function reuse(generationId: number) {
    const generation = generations.find((g) => g.id === generationId);
    if (!generation) return;
    const copied = copyGenerationToForm(generation, form, models, loras, nextLoraKey);
    setUi((state) => ({
      ...state,
      form: copied.form,
      notice: copied.skipped ? UNAVAILABLE_SETTINGS_NOTICE : null,
      sendError: null,
      scrollRequest: state.scrollRequest + 1,
    }));
  }

  function listStatus(): GenerationListStatus | null {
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
  const title = featureInfo('image').label;

  return {
    disabledViewProps: enabled ? null : { title, message: FEATURE_DISABLED_MESSAGE },
    viewProps: {
      title,
      form:
        model !== null
          ? {
              notice: ui.notice,
              sendError: ui.sendError,
              values: {
                prompt: form.prompt,
                negativePrompt: form.negativePrompt,
                model,
                size: form.size,
                sampler: form.sampler,
                steps: form.steps,
                cfg: form.cfg,
                seed: form.seed,
                batchSize: form.batchSize,
              },
              loras: form.loras.map((row) => ({
                id: row.key,
                name: row.name,
                options: loraOptionsForRow(loras, form.loras, row.key),
                strength: row.strength,
                nameError: errors.loras[row.key]?.name ?? null,
                strengthError: errors.loras[row.key]?.strength ?? null,
              })),
              modelOptions: models,
              sizeOptions: SIZE_OPTIONS,
              samplerOptions: SAMPLER_OPTIONS,
              batchSizeOptions: BATCH_SIZE_OPTIONS,
              showAddLora: loras.length > 0,
              canAddLora: canAddLora(loras, form.loras),
              errors: {
                prompt: errors.prompt,
                negativePrompt: errors.negativePrompt,
                steps: errors.steps,
                cfg: errors.cfg,
                seed: errors.seed,
              },
              ranges: IMAGE_FORM_RANGES,
              hint: SETTINGS_HINT,
              submitting: createMutation.isPending,
              scrollRequest: ui.scrollRequest,
              onFieldChange: (field, value) =>
                setUi((state) => ({ ...state, form: { ...state.form, [field]: value } })),
              onLoraAdd: addLora,
              onLoraNameChange: (id, name) =>
                updateLoras((rows) => rows.map((row) => (row.key === id ? { ...row, name } : row))),
              onLoraStrengthChange: (id, strength) =>
                updateLoras((rows) =>
                  rows.map((row) => (row.key === id ? { ...row, strength } : row)),
                ),
              onLoraRemove: (id) => updateLoras((rows) => rows.filter((row) => row.key !== id)),
              onSubmit: submit,
            }
          : null,
      formUnavailableMessage: NO_IMAGE_MODEL_MESSAGE,
      list: {
        status: listStatus(),
        items: generations.map((generation) => toGenerationItem(generation, projectId, now)),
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
    },
  };
}
