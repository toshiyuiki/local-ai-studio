import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../api/client';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import {
  fetchImageModels,
  fetchLoras,
  fetchProjectImageModels,
  fetchProjectLoras,
  updateProjectImageModels,
  updateProjectLoras,
} from '../../../services/admin/imageModelsApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import { projectQueryKeys } from '../../../services/projects/queryKeys';
import { errorMessage, successMessage, type FormMessage } from '../formMessage';
import { toLoadStatus } from '../loadStatus';
import {
  COMFYUI_UNAVAILABLE_NOTICE,
  IMAGE_ALLOWANCE_TEXTS,
  missingInComfyUILabel,
  type ImageAllowanceKind,
  type ProjectImageAllowanceSectionProps,
} from './projectImageAllowances';
import { toLlmModelOptions } from './projectLlmModels';
import type { ProjectImageAllowanceSectionViewProps } from './ProjectImageAllowanceSectionView';
import { sameSet } from './sameSet';

/** 区画ごとの API と問い合わせのキー */
type AllowanceApi = {
  /** 許可しているもの */
  allowedKey: (projectId: number) => readonly unknown[];
  fetchAllowed: (projectId: number) => Promise<{ name: string }[]>;
  update: (projectId: number, names: readonly string[]) => Promise<{ name: string }[]>;
  /** ComfyUI にあるもの */
  comfyuiKey: readonly unknown[];
  fetchComfyUI: () => Promise<{ name: string }[]>;
};

const APIS: Record<ImageAllowanceKind, AllowanceApi> = {
  imageModels: {
    allowedKey: adminQueryKeys.projectImageModels,
    fetchAllowed: fetchProjectImageModels,
    update: updateProjectImageModels,
    comfyuiKey: adminQueryKeys.imageModels,
    fetchComfyUI: fetchImageModels,
  },
  loras: {
    allowedKey: adminQueryKeys.projectLoras,
    fetchAllowed: fetchProjectLoras,
    update: updateProjectLoras,
    comfyuiKey: adminQueryKeys.loras,
    fetchComfyUI: fetchLoras,
  },
};

// プロジェクトの詳細の「利用できる画像生成モデル」「利用できる LoRA」の区画の Presenter
// （14_screen_image.md の「2.」）。保存の流れは「利用できる LLM」（useProjectLlmModelsPresenter）と同じ
export function useProjectImageAllowancePresenter({
  kind,
  projectId,
  imageEnabled,
}: ProjectImageAllowanceSectionProps): { viewProps: ProjectImageAllowanceSectionViewProps } {
  const api = APIS[kind];
  const texts = IMAGE_ALLOWANCE_TEXTS[kind];
  const queryClient = useQueryClient();
  const allowedQuery = useQuery({
    queryKey: api.allowedKey(projectId),
    queryFn: () => api.fetchAllowed(projectId),
  });
  const comfyuiQuery = useQuery({ queryKey: api.comfyuiKey, queryFn: api.fetchComfyUI });

  // チェックの入力（null のときは、サーバーの許可をそのまま表示する）
  const [draft, setDraft] = useState<ReadonlySet<string> | null>(null);
  const [message, setMessage] = useState<FormMessage | null>(null);

  const mutation = useMutation({
    mutationFn: (names: readonly string[]) => api.update(projectId, names),
    onSuccess: (saved) => {
      queryClient.setQueryData(api.allowedKey(projectId), saved);
      setDraft(null);
      setMessage(successMessage('保存しました'));
      // 許可しているプロジェクトの数が変わるため、ComfyUI の一覧を取り直す
      void queryClient.invalidateQueries({ queryKey: api.comfyuiKey });
      // プロジェクトの画面（GET /api/projects/{id}）の image_models・loras を古いまま使わないよう、
      // キャッシュを消す
      queryClient.removeQueries({ queryKey: projectQueryKeys.all });
    },
    onError: (error) => {
      setMessage(errorMessage(toMutationErrorMessage(error, '保存')));
      if (!(error instanceof ApiError)) return;
      // ComfyUI にないもの（400）・ComfyUI に接続できない（503）ときは、ComfyUI の一覧を取り直す。
      // 一覧から消えたものは、チェックの入力からも外れる（下の checked）
      if (error.status === 400 || error.status === 503) void comfyuiQuery.refetch();
      // ほかの変更と重なった（409）ときは、今の許可を取り直す
      if (error.status === 409) void allowedQuery.refetch();
    },
  });

  const allowedNames = (allowedQuery.data ?? []).map((item) => item.name);
  const allowed: ReadonlySet<string> = new Set(allowedNames);
  // ComfyUI の一覧を取得できないときは null（許可しているものだけを並べる）。
  // 取り直しに失敗したときに、前に取得した古い一覧を並べないよう、エラーのときは使わない
  const comfyuiNames =
    comfyuiQuery.data && !comfyuiQuery.isError ? comfyuiQuery.data.map((item) => item.name) : null;
  // 並べ方は LLM と同じ（名前の順。許可しているが一覧にないものには印を付ける）
  const options = toLlmModelOptions(comfyuiNames, allowedNames);
  // チェックは、並べているものの中だけで数える（一覧から消えたものを、見えないまま送らないため）
  const shown = new Set(options.map((option) => option.name));
  const checked: ReadonlySet<string> = draft
    ? new Set([...draft].filter((name) => shown.has(name)))
    : allowed;
  const hasChanges = !sameSet(checked, allowed);

  const notices: string[] = [];
  if (!imageEnabled) notices.push(texts.imageDisabledNotice);
  if (comfyuiQuery.isError && !comfyuiQuery.isFetching) notices.push(COMFYUI_UNAVAILABLE_NOTICE);

  // ComfyUI の一覧の最初の取得中も、読み込み中と表示する（チェックボックスの並びが途中で変わらないように）
  const status =
    toLoadStatus(allowedQuery, texts.loadTarget) ??
    (comfyuiQuery.isPending && comfyuiQuery.isFetching ? { kind: 'loading' as const } : null);

  return {
    viewProps: {
      texts,
      status,
      notices,
      items: options.map((option) => ({
        name: option.name,
        label: option.missing ? missingInComfyUILabel(option.name) : option.name,
        checked: checked.has(option.name),
      })),
      canSave: hasChanges && !mutation.isPending,
      saving: mutation.isPending,
      message,
      onReload: () => void allowedQuery.refetch(),
      onChange: (name, value) => {
        const next = new Set(checked);
        if (value) next.add(name);
        else next.delete(name);
        setDraft(next);
        setMessage(null);
      },
      onSave: () => {
        if (!hasChanges || mutation.isPending) return;
        mutation.mutate([...checked].sort());
      },
    },
  };
}
