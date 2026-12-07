import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatModelSize } from '../../../services/admin/format';
import { fetchLlmImportFiles } from '../../../services/admin/llmModelsApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import { formatDateTime } from '../../../services/text/dateTime';
import { toLoadStatus } from '../loadStatus';
import type { LlmImportSectionViewProps } from './LlmImportSectionView';

// 「ファイルから取り込む」の区画の Presenter（12_screen_chat.md の「8.」）
export function useLlmImportSectionPresenter(): {
  viewProps: LlmImportSectionViewProps;
  /** 取り込みのダイアログで取り込むファイル（開いていないときは null） */
  importingFileName: string | null;
  /** 取り込みのダイアログを閉じる */
  closeDialog: () => void;
} {
  const query = useQuery({ queryKey: adminQueryKeys.llmImports, queryFn: fetchLlmImportFiles });
  const [importingFileName, setImportingFileName] = useState<string | null>(null);

  return {
    viewProps: {
      status: toLoadStatus(query, 'ファイルの一覧'),
      rows: (query.data ?? []).map((file) => ({
        fileName: file.file_name,
        size: formatModelSize(file.size),
        modifiedAt: formatDateTime(file.modified_at),
      })),
      reloading: query.isFetching,
      onReload: () => void query.refetch(),
      onImport: (fileName) => setImportingFileName(fileName),
    },
    importingFileName,
    closeDialog: () => setImportingFileName(null),
  };
}
