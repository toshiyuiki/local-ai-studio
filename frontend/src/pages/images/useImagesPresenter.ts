import { useEffect, useRef, useState } from 'react';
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
  EMPTY_GENERATIONS_MESSAGE,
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

/** 生成の一覧を取り直す */
function refreshGenerationsOf(queryClient: QueryClient, projectId: number) {
  return queryClient.invalidateQueries({ queryKey: imageQueryKeys.generations(projectId) });
}

/** 生成の作成で送る値（送ったときのプロジェクトの ID を入れる） */
type CreateVariables = { projectId: number; request: ImageGenerationCreateRequest };

/** 取り消し・削除で送る値（送ったときのプロジェクトの ID を入れる） */
type GenerationVariables = { projectId: number; id: number };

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
    // 待ち・生成中の生成がある間だけ、2 秒ごとに取り直す（画面を離れれば止まる。エラーの間は止める）
    refetchInterval: (query) => generationsRefetchInterval(query.state),
  });
  const generations = generationsQuery.data ?? [];

  // 読み込みが 403（画像生成が無効になった）なら、プロジェクトの情報を取り直す（無効の表示に変わる）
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
      createImageGeneration(sentProjectId, request),
    // 入力はそのまま残す（少し変えて続けて生成できるように）
    onSuccess: (_, { projectId: sentProjectId }) =>
      refreshGenerationsOf(queryClient, sentProjectId),
    onError: (error, { projectId: sentProjectId }) => {
      // 400（モデル・LoRA が使えなくなった）・403（画像生成が無効になった）は、送ったプロジェクトの情報を取り直す
      if (toCreateErrorAction(error).refetchProject) refreshProject(queryClient, sentProjectId);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, id }: GenerationVariables) =>
      cancelImageGeneration(sentProjectId, id),
    onSuccess: (_, { projectId: sentProjectId }) =>
      refreshGenerationsOf(queryClient, sentProjectId),
    // 409（すでに終わっていた）などは、今の一覧を取り直す（文言は呼び出しごとの callback で出す）
    onError: (_, { projectId: sentProjectId }) => {
      void refreshGenerationsOf(queryClient, sentProjectId);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ projectId: sentProjectId, id }: GenerationVariables) =>
      deleteImageGeneration(sentProjectId, id),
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

  const model = resolveModel(models, form.model);
  const check = model !== null ? checkImageForm(form, model) : null;
  const errors = ui.showErrors && check ? check.errors : NO_ERRORS;

  function submit() {
    if (creating || check === null) return;
    if (check.request === null) {
      patchUi({ showErrors: true });
      return;
    }
    patchUi({ showErrors: true, sendError: null, notice: null });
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

  const busyId = canceling
    ? (cancelMutation.variables?.id ?? null)
    : deletingNow
      ? (deleteMutation.variables?.id ?? null)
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
              submitting: creating,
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
    },
  };
}
