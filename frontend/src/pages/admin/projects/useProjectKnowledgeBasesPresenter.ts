import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../api/client';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import {
  fetchKnowledgeBases,
  fetchProjectKnowledgeBases,
  updateProjectKnowledgeBases,
} from '../../../services/admin/knowledgeBasesApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import { projectQueryKeys } from '../../../services/projects/queryKeys';
import { errorMessage, successMessage, type FormMessage } from '../formMessage';
import { toLoadStatus } from '../loadStatus';
import {
  knowledgeBaseOptionLabel,
  RAG_DISABLED_NOTICE,
  toKnowledgeBaseOptions,
  type ProjectKnowledgeBasesSectionProps,
} from './projectKnowledgeBases';
import type { ProjectKnowledgeBasesSectionViewProps } from './ProjectKnowledgeBasesSectionView';
import { sameSet } from './sameSet';

// プロジェクトの詳細の「利用できるナレッジ」の区画の Presenter（13_screen_rag.md の「2.」。
// 作りは「利用できる LLM」の区画にならう）
export function useProjectKnowledgeBasesPresenter({
  projectId,
  ragEnabled,
}: ProjectKnowledgeBasesSectionProps): { viewProps: ProjectKnowledgeBasesSectionViewProps } {
  const queryClient = useQueryClient();
  const assignedQuery = useQuery({
    queryKey: adminQueryKeys.projectKnowledgeBases(projectId),
    queryFn: () => fetchProjectKnowledgeBases(projectId),
  });
  const allQuery = useQuery({
    queryKey: adminQueryKeys.knowledgeBases,
    queryFn: fetchKnowledgeBases,
  });

  // チェックの入力（null のときは、サーバーの割り当てをそのまま表示する）
  const [draft, setDraft] = useState<ReadonlySet<number> | null>(null);
  const [message, setMessage] = useState<FormMessage | null>(null);

  const mutation = useMutation({
    mutationFn: (ids: readonly number[]) => updateProjectKnowledgeBases(projectId, ids),
    onSuccess: (saved) => {
      queryClient.setQueryData(adminQueryKeys.projectKnowledgeBases(projectId), saved);
      setDraft(null);
      setMessage(successMessage('保存しました'));
      // 割り当てたプロジェクトの数（project_count）が変わるため、ナレッジの一覧を取り直す
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.knowledgeBases });
      // プロジェクトの画面（GET /api/projects/{id}）の knowledge_bases を古いまま使わないよう、キャッシュを消す
      queryClient.removeQueries({ queryKey: projectQueryKeys.all });
    },
    onError: (error) => {
      setMessage(errorMessage(toMutationErrorMessage(error, '保存')));
      if (!(error instanceof ApiError)) return;
      // 存在しない・アーカイブしたナレッジ（400）、ほかの変更と重なった（409）ときは、
      // ナレッジの一覧と割り当てを取り直す。並びから消えたナレッジは、チェックの入力からも外れる（下の checked）
      if (error.status === 400 || error.status === 409) {
        void allQuery.refetch();
        void assignedQuery.refetch();
      }
    },
  });

  const assigned = assignedQuery.data ?? [];
  const assignedIds: ReadonlySet<number> = new Set(assigned.map((kb) => kb.id));
  const options = toKnowledgeBaseOptions(allQuery.data ?? [], assigned);
  // チェックは、並べているナレッジの中だけで数える（並びから消えたナレッジを、見えないまま送らないため）
  const shown = new Set(options.map((option) => option.id));
  const checked: ReadonlySet<number> = draft
    ? new Set([...draft].filter((id) => shown.has(id)))
    : assignedIds;
  const hasChanges = !sameSet(checked, assignedIds);

  const notices: string[] = [];
  if (!ragEnabled) notices.push(RAG_DISABLED_NOTICE);

  // 割り当てとナレッジの一覧の両方を読み込めてから並べる（チェックボックスの並びが途中で変わらないように）
  const status =
    toLoadStatus(assignedQuery, '利用できるナレッジ') ?? toLoadStatus(allQuery, 'ナレッジの一覧');

  return {
    viewProps: {
      status,
      notices,
      knowledgeBases: options.map((option) => ({
        id: option.id,
        label: knowledgeBaseOptionLabel(option),
        checked: checked.has(option.id),
      })),
      canSave: hasChanges && !mutation.isPending,
      saving: mutation.isPending,
      message,
      onReload: () => {
        if (assignedQuery.isError) void assignedQuery.refetch();
        if (allQuery.isError) void allQuery.refetch();
      },
      onChange: (id, value) => {
        const next = new Set(checked);
        if (value) next.add(id);
        else next.delete(id);
        setDraft(next);
        setMessage(null);
      },
      onSave: () => {
        if (!hasChanges || mutation.isPending) return;
        // ID の小さい順で送る
        mutation.mutate([...checked].sort((a, b) => a - b));
      },
    },
  };
}
