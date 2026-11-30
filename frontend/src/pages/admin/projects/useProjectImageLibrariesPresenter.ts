import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../api/client';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import {
  fetchImageLibraries,
  fetchProjectImageLibraries,
  updateProjectImageLibraries,
} from '../../../services/admin/imageLibrariesApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import { projectQueryKeys } from '../../../services/projects/queryKeys';
import { errorMessage, successMessage, type FormMessage } from '../formMessage';
import { toLoadStatus } from '../loadStatus';
import {
  IMAGE_SEARCH_DISABLED_NOTICE,
  imageLibraryOptionLabel,
  toImageLibraryOptions,
  type ProjectImageLibrariesSectionProps,
} from './projectImageLibraries';
import type { ProjectImageLibrariesSectionViewProps } from './ProjectImageLibrariesSectionView';
import { sameSet } from './sameSet';

// プロジェクトの詳細の「利用できる画像ライブラリ」の区画の Presenter
// （16_screen_image_search.md の「3.」。作りは「利用できるナレッジ」の区画と同じ）
export function useProjectImageLibrariesPresenter({
  projectId,
  imageSearchEnabled,
}: ProjectImageLibrariesSectionProps): { viewProps: ProjectImageLibrariesSectionViewProps } {
  const queryClient = useQueryClient();
  const assignedQuery = useQuery({
    queryKey: adminQueryKeys.projectImageLibraries(projectId),
    queryFn: () => fetchProjectImageLibraries(projectId),
  });
  const allQuery = useQuery({
    queryKey: adminQueryKeys.imageLibraries,
    queryFn: fetchImageLibraries,
  });

  // チェックの入力（null のときは、サーバーの割り当てをそのまま表示する）
  const [draft, setDraft] = useState<ReadonlySet<number> | null>(null);
  const [message, setMessage] = useState<FormMessage | null>(null);

  const mutation = useMutation({
    mutationFn: (ids: readonly number[]) => updateProjectImageLibraries(projectId, ids),
    onSuccess: (saved) => {
      queryClient.setQueryData(adminQueryKeys.projectImageLibraries(projectId), saved);
      setDraft(null);
      setMessage(successMessage('保存しました'));
      // 割り当てたプロジェクトの数（project_count）が変わるため、画像ライブラリの一覧を取り直す
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.imageLibraries });
      // プロジェクトの画面（GET /api/projects/{id}）の image_libraries を古いまま使わないよう、キャッシュを消す
      queryClient.removeQueries({ queryKey: projectQueryKeys.all });
    },
    onError: (error) => {
      setMessage(errorMessage(toMutationErrorMessage(error, '保存')));
      if (!(error instanceof ApiError)) return;
      // 存在しない・アーカイブした画像ライブラリ（400）、ほかの変更と重なった（409）ときは、
      // 画像ライブラリの一覧と割り当てを取り直す。並びから消えたものは、チェックの入力からも外れる（下の checked）
      if (error.status === 400 || error.status === 409) {
        void allQuery.refetch();
        void assignedQuery.refetch();
      }
    },
  });

  const assigned = assignedQuery.data ?? [];
  const assignedIds: ReadonlySet<number> = new Set(assigned.map((library) => library.id));
  const options = toImageLibraryOptions(allQuery.data ?? [], assigned);
  // チェックは、並べている画像ライブラリの中だけで数える（並びから消えたものを、見えないまま送らないため）
  const shown = new Set(options.map((option) => option.id));
  const checked: ReadonlySet<number> = draft
    ? new Set([...draft].filter((id) => shown.has(id)))
    : assignedIds;
  const hasChanges = !sameSet(checked, assignedIds);

  const notices: string[] = [];
  if (!imageSearchEnabled) notices.push(IMAGE_SEARCH_DISABLED_NOTICE);

  // 割り当てと画像ライブラリの一覧の両方を読み込めてから並べる（チェックボックスの並びが途中で変わらないように）
  const status =
    toLoadStatus(assignedQuery, '利用できる画像ライブラリ') ??
    toLoadStatus(allQuery, '画像ライブラリの一覧');

  return {
    viewProps: {
      status,
      notices,
      imageLibraries: options.map((option) => ({
        id: option.id,
        label: imageLibraryOptionLabel(option),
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
