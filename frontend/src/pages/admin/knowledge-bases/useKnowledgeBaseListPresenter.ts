import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { archivedLabel } from '../../../services/admin/format';
import { formatDateTime } from '../../../services/text/dateTime';
import { fetchKnowledgeBases } from '../../../services/admin/knowledgeBasesApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { AdminKnowledgeBase } from '../../../services/admin/types';
import { toLoadStatus } from '../loadStatus';
import type { KnowledgeBaseListViewProps } from './KnowledgeBaseListView';

type KnowledgeBaseListPresenter = {
  viewProps: KnowledgeBaseListViewProps;
  /** 追加のダイアログを開いているか */
  createDialogOpen: boolean;
  /** 追加のダイアログを閉じる（入力は捨てる） */
  closeCreateDialog: () => void;
  /** 追加できたときに呼ぶ（作ったナレッジの詳細へ移る） */
  handleCreated: (knowledgeBase: AdminKnowledgeBase) => void;
};

// ナレッジの一覧の Presenter（13_screen_rag.md の「2.」。並び順・チェックボックスはプロジェクトの一覧と同じ）
export function useKnowledgeBaseListPresenter(): KnowledgeBaseListPresenter {
  const query = useQuery({ queryKey: adminQueryKeys.knowledgeBases, queryFn: fetchKnowledgeBases });
  const navigate = useNavigate();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);

  // API が ID の順で返すので、その順のまま並べる
  const knowledgeBases = (query.data ?? []).filter((kb) => includeArchived || !kb.is_archived);

  return {
    viewProps: {
      status: toLoadStatus(query, 'ナレッジの一覧'),
      rows: knowledgeBases.map((kb) => ({
        id: kb.id,
        name: kb.name,
        documentCount: kb.document_count,
        projectCount: kb.project_count,
        status: archivedLabel(kb.is_archived),
        createdAt: formatDateTime(kb.created_at),
        detailPath: `/admin/knowledge-bases/${kb.id}`,
      })),
      includeArchived,
      onIncludeArchivedChange: setIncludeArchived,
      onReload: () => void query.refetch(),
      onAdd: () => setCreateDialogOpen(true),
    },
    createDialogOpen,
    closeCreateDialog: () => setCreateDialogOpen(false),
    // 続けて文書を登録できるように、作ったナレッジの詳細へ移る
    handleCreated: (knowledgeBase) => navigate(`/admin/knowledge-bases/${knowledgeBase.id}`),
  };
}
