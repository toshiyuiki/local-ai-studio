import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../api/client';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import {
  fetchImageLibraries,
  fetchProjectImageLibraries,
  updateProjectImageLibraries,
} from '../../../services/admin/imageLibrariesApi';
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
  ASSIGNMENT_TEXTS,
  assignmentOptionLabel,
  toAssignmentOptions,
  type AssignableItem,
  type AssignmentKind,
  type ProjectAssignmentSectionProps,
} from './projectAssignments';
import type { ProjectAssignmentSectionViewProps } from './ProjectAssignmentSectionView';
import { sameSet } from './sameSet';

/** 区画ごとの API と問い合わせのキー */
type AssignmentApi = {
  /** プロジェクトに割り当てているもの */
  assignedKey: (projectId: number) => readonly unknown[];
  fetchAssigned: (projectId: number) => Promise<AssignableItem[]>;
  update: (projectId: number, ids: readonly number[]) => Promise<AssignableItem[]>;
  /** 一覧（アーカイブしたものも含む） */
  allKey: readonly unknown[];
  fetchAll: () => Promise<AssignableItem[]>;
};

const APIS: Record<AssignmentKind, AssignmentApi> = {
  knowledgeBases: {
    assignedKey: adminQueryKeys.projectKnowledgeBases,
    fetchAssigned: fetchProjectKnowledgeBases,
    update: updateProjectKnowledgeBases,
    allKey: adminQueryKeys.knowledgeBases,
    fetchAll: fetchKnowledgeBases,
  },
  imageLibraries: {
    assignedKey: adminQueryKeys.projectImageLibraries,
    fetchAssigned: fetchProjectImageLibraries,
    update: updateProjectImageLibraries,
    allKey: adminQueryKeys.imageLibraries,
    fetchAll: fetchImageLibraries,
  },
};

// プロジェクトの詳細の「利用できるナレッジ」「利用できる画像ライブラリ」の区画の Presenter
// （13_screen_rag.md の「2.」、16_screen_image_search.md の「3.」。作りは「利用できる LLM」の区画にならう）
export function useProjectAssignmentPresenter({
  kind,
  projectId,
  featureEnabled,
}: ProjectAssignmentSectionProps): { viewProps: ProjectAssignmentSectionViewProps } {
  const api = APIS[kind];
  const texts = ASSIGNMENT_TEXTS[kind];
  const queryClient = useQueryClient();
  const assignedQuery = useQuery({
    queryKey: api.assignedKey(projectId),
    queryFn: () => api.fetchAssigned(projectId),
  });
  const allQuery = useQuery({
    queryKey: api.allKey,
    queryFn: api.fetchAll,
  });

  // チェックの入力（null のときは、サーバーの割り当てをそのまま表示する）
  const [draft, setDraft] = useState<ReadonlySet<number> | null>(null);
  const [message, setMessage] = useState<FormMessage | null>(null);

  const mutation = useMutation({
    mutationFn: (ids: readonly number[]) => api.update(projectId, ids),
    onSuccess: (saved) => {
      queryClient.setQueryData(api.assignedKey(projectId), saved);
      setDraft(null);
      setMessage(successMessage('保存しました'));
      // 割り当てたプロジェクトの数（project_count）が変わるため、一覧を取り直す
      void queryClient.invalidateQueries({ queryKey: api.allKey });
      // プロジェクトの画面（GET /api/projects/{id}）の knowledge_bases・image_libraries を
      // 古いまま使わないよう、キャッシュを消す
      queryClient.removeQueries({ queryKey: projectQueryKeys.all });
    },
    onError: (error) => {
      setMessage(errorMessage(toMutationErrorMessage(error, '保存')));
      if (!(error instanceof ApiError)) return;
      // 存在しない・アーカイブしたもの（400）、ほかの変更と重なった（409）ときは、
      // 一覧と割り当てを取り直す。並びから消えたものは、チェックの入力からも外れる（下の checked）
      if (error.status === 400 || error.status === 409) {
        void allQuery.refetch();
        void assignedQuery.refetch();
      }
    },
  });

  const assigned = assignedQuery.data ?? [];
  const assignedIds: ReadonlySet<number> = new Set(assigned.map((item) => item.id));
  const options = toAssignmentOptions(allQuery.data ?? [], assigned);
  // チェックは、並べているものの中だけで数える（並びから消えたものを、見えないまま送らないため）
  const shown = new Set(options.map((option) => option.id));
  const checked: ReadonlySet<number> = draft
    ? new Set([...draft].filter((id) => shown.has(id)))
    : assignedIds;
  const hasChanges = !sameSet(checked, assignedIds);

  const notices: string[] = [];
  if (!featureEnabled) notices.push(texts.featureDisabledNotice);

  // 割り当てと一覧の両方を読み込めてから並べる（チェックボックスの並びが途中で変わらないように）
  const status =
    toLoadStatus(assignedQuery, texts.assignedLoadTarget) ??
    toLoadStatus(allQuery, texts.allLoadTarget);

  return {
    viewProps: {
      texts,
      status,
      notices,
      items: options.map((option) => ({
        id: option.id,
        label: assignmentOptionLabel(option),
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
