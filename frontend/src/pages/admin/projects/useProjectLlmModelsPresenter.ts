import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../api/client';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import {
  fetchLlmModels,
  fetchProjectLlmModels,
  updateProjectLlmModels,
} from '../../../services/admin/llmModelsApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import { projectQueryKeys } from '../../../services/projects/queryKeys';
import { errorMessage, successMessage, type FormMessage } from '../formMessage';
import { toLoadStatus } from '../loadStatus';
import {
  CHAT_AND_RAG_DISABLED_NOTICE,
  OLLAMA_UNAVAILABLE_NOTICE,
  toLlmModelOptions,
  type ProjectLlmModelsSectionProps,
} from './projectLlmModels';
import type { ProjectLlmModelsSectionViewProps } from './ProjectLlmModelsSectionView';
import { sameSet } from './sameSet';

// プロジェクトの詳細の「利用できる LLM」の区画の Presenter（12_screen_chat.md の「2.」）
export function useProjectLlmModelsPresenter({
  projectId,
  chatEnabled,
  ragEnabled,
}: ProjectLlmModelsSectionProps): { viewProps: ProjectLlmModelsSectionViewProps } {
  const queryClient = useQueryClient();
  const allowedQuery = useQuery({
    queryKey: adminQueryKeys.projectLlmModels(projectId),
    queryFn: () => fetchProjectLlmModels(projectId),
  });
  const ollamaQuery = useQuery({ queryKey: adminQueryKeys.llmModels, queryFn: fetchLlmModels });

  // チェックの入力（null のときは、サーバーの許可をそのまま表示する）
  const [draft, setDraft] = useState<ReadonlySet<string> | null>(null);
  const [message, setMessage] = useState<FormMessage | null>(null);

  const mutation = useMutation({
    mutationFn: (names: readonly string[]) => updateProjectLlmModels(projectId, names),
    onSuccess: (saved) => {
      queryClient.setQueryData(adminQueryKeys.projectLlmModels(projectId), saved);
      setDraft(null);
      setMessage(successMessage('保存しました'));
      // 許可しているプロジェクトの数が変わるため、LLM の一覧を取り直す
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.llmModels });
      // プロジェクトの画面（GET /api/projects/{id}）の llm_models を古いまま使わないよう、キャッシュを消す
      queryClient.removeQueries({ queryKey: projectQueryKeys.all });
    },
    onError: (error) => {
      setMessage(errorMessage(toMutationErrorMessage(error, '保存')));
      if (!(error instanceof ApiError)) return;
      // Ollama にないモデル（400）・Ollama に接続できない（503）ときは、Ollama の一覧を取り直す。
      // 一覧から消えたモデルは、チェックの入力からも外れる（下の checked）
      if (error.status === 400 || error.status === 503) void ollamaQuery.refetch();
      // ほかの変更と重なった（409）ときは、今の許可を取り直す
      if (error.status === 409) void allowedQuery.refetch();
    },
  });

  const allowedNames = (allowedQuery.data ?? []).map((model) => model.name);
  const allowed: ReadonlySet<string> = new Set(allowedNames);
  // Ollama の一覧を取得できないときは null（許可している LLM だけを並べる）。
  // 取り直しに失敗したときに、前に取得した古い一覧を並べないよう、エラーのときは使わない
  const ollamaNames =
    ollamaQuery.data && !ollamaQuery.isError ? ollamaQuery.data.map((model) => model.name) : null;
  const options = toLlmModelOptions(ollamaNames, allowedNames);
  // チェックは、並べている LLM の中だけで数える（一覧から消えたモデルを、見えないまま送らないため）
  const shown = new Set(options.map((option) => option.name));
  const checked: ReadonlySet<string> = draft
    ? new Set([...draft].filter((name) => shown.has(name)))
    : allowed;
  const hasChanges = !sameSet(checked, allowed);

  const notices: string[] = [];
  if (!chatEnabled && !ragEnabled) notices.push(CHAT_AND_RAG_DISABLED_NOTICE);
  if (ollamaQuery.isError && !ollamaQuery.isFetching) notices.push(OLLAMA_UNAVAILABLE_NOTICE);

  // Ollama の一覧の最初の取得中も、読み込み中と表示する（チェックボックスの並びが途中で変わらないように）
  const status =
    toLoadStatus(allowedQuery, '利用できる LLM') ??
    (ollamaQuery.isPending && ollamaQuery.isFetching ? { kind: 'loading' as const } : null);

  return {
    viewProps: {
      status,
      notices,
      models: options.map((option) => ({
        name: option.name,
        label: option.missing ? `${option.name}（Ollama にありません）` : option.name,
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
