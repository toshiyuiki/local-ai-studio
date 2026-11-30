import { useQuery } from '@tanstack/react-query';
import { formatModelSize } from '../../../services/admin/format';
import { formatDateTime } from '../../../services/text/dateTime';
import { fetchLlmModels } from '../../../services/admin/llmModelsApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import { toOllamaLoadStatus } from '../loadStatus';
import type { LlmModelListViewProps } from './LlmModelListView';

// LLM の一覧の Presenter（12_screen_chat.md の「2.」）
export function useLlmModelListPresenter(): { viewProps: LlmModelListViewProps } {
  const query = useQuery({ queryKey: adminQueryKeys.llmModels, queryFn: fetchLlmModels });

  return {
    viewProps: {
      status: toOllamaLoadStatus(query, 'LLM の一覧'),
      rows: (query.data ?? []).map((model) => ({
        name: model.name,
        parameterSize: model.parameter_size ?? 'ー',
        size: formatModelSize(model.size),
        modifiedAt: formatDateTime(model.modified_at),
        projectCount: model.project_count,
      })),
      onReload: () => void query.refetch(),
    },
  };
}
