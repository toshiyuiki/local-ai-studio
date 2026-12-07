import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import { formatModelSize } from '../../../services/admin/format';
import { formatDateTime } from '../../../services/text/dateTime';
import { deleteLlmModel, fetchLlmModels } from '../../../services/admin/llmModelsApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { AdminLlmModel } from '../../../services/admin/types';
import { errorMessage, successMessage, type FormMessage } from '../formMessage';
import { toOllamaLoadStatus } from '../loadStatus';
import { deleteLlmModelConfirmMessage, importedLlmModelMessage } from './llmModels';
import type { LlmModelListViewProps } from './LlmModelListView';

// LLM の一覧の Presenter（12_screen_chat.md の「2.」。削除と、取り込みのお知らせは「8.」）
export function useLlmModelListPresenter(): {
  viewProps: LlmModelListViewProps;
  /** 取り込めたとき（取り込みの区画から呼ぶ。表の上にお知らせを出す） */
  onImported: (model: AdminLlmModel) => void;
} {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: adminQueryKeys.llmModels, queryFn: fetchLlmModels });
  // 表の上に出すお知らせ（削除・取り込みの結果）
  const [message, setMessage] = useState<FormMessage | null>(null);
  // 削除の確認をしている LLM（していないときは null）
  const [deleting, setDeleting] = useState<AdminLlmModel | null>(null);

  const deleteMutation = useMutation({
    mutationFn: (model: AdminLlmModel) => deleteLlmModel(model.name),
    onSuccess: (_, model) => setMessage(successMessage(`「${model.name}」を削除しました`)),
    onError: (error) => setMessage(errorMessage(toMutationErrorMessage(error, '削除'))),
    onSettled: () => {
      setDeleting(null);
      // 成功しても失敗しても（すでにない 404 など）、今の一覧を表示する
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.llmModels });
    },
  });

  const models = query.data ?? [];

  return {
    viewProps: {
      status: toOllamaLoadStatus(query, 'LLM の一覧'),
      rows: models.map((model) => ({
        name: model.name,
        parameterSize: model.parameter_size ?? 'ー',
        size: formatModelSize(model.size),
        modifiedAt: formatDateTime(model.modified_at),
        projectCount: model.project_count,
      })),
      message,
      onReload: () => void query.refetch(),
      onDelete: (name) => {
        const model = models.find((m) => m.name === name);
        if (!model) return;
        setMessage(null);
        setDeleting(model);
      },
      confirm: deleting
        ? {
            title: 'LLM の削除',
            message: deleteLlmModelConfirmMessage(deleting),
            confirmLabel: deleteMutation.isPending ? '削除中…' : '削除する',
            danger: true,
            busy: deleteMutation.isPending,
            onConfirm: () => deleteMutation.mutate(deleting),
            onCancel: () => {
              if (!deleteMutation.isPending) setDeleting(null);
            },
          }
        : null,
    },
    onImported: (model) => setMessage(successMessage(importedLlmModelMessage(model.name))),
  };
}
