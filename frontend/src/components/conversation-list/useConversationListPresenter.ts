import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  isForbiddenError,
  isLoadingQuery,
  toLoadErrorMessage,
} from '../../services/errors/loadErrors';
import { conversationTitle } from '../../services/conversation/format';
import { conversationKindApi } from '../../services/conversation/conversationKinds';
import { groupByDate } from '../../services/conversation/historyGroups';
import type { ConversationKind } from '../../services/conversation/types';
import { projectQueryKeys } from '../../services/projects/queryKeys';
import type { ConversationListStatus, ConversationListViewProps } from './ConversationListView';

// 会話の一覧（右のカラム）の Presenter（12_screen_chat.md の「3.」、13_screen_rag.md の「3.」、17_screen_layout.md の「4.」）。
// 自分の会話（updated_at の新しい順。並びは API が決める）を、日付で分けて出す（今日・昨日・今週・今月・月ごと）。
// 名前の下に日時を出し、RAG の会話はナレッジの名前も出す
export function useConversationListPresenter(
  projectId: number,
  kind: ConversationKind,
): {
  viewProps: ConversationListViewProps;
} {
  const queryClient = useQueryClient();
  const api = conversationKindApi(kind);
  const query = useQuery({
    queryKey: api.queryKeys.conversations(projectId),
    queryFn: () => api.fetchConversations(projectId),
  });

  // 403（機能が無効になった）なら、プロジェクトの情報を取り直す（無効の表示に変わる）
  const forbidden = isForbiddenError(query.error);
  useEffect(() => {
    if (forbidden) {
      void queryClient.invalidateQueries({ queryKey: projectQueryKeys.detail(projectId) });
    }
  }, [forbidden, projectId, queryClient]);

  function status(): ConversationListStatus | null {
    if (isLoadingQuery(query)) return { kind: 'loading' };
    if (query.isError) {
      return { kind: 'error', message: toLoadErrorMessage(query.error, '会話') };
    }
    return null;
  }

  // 日付で分ける基準の今の日時は、一覧を取得した時刻にする（画面を開いたまま日付が変わっても、
  // 一覧を取り直すまでは分け直さない。17_screen_layout.md の「4.」の「日付で分ける」）
  const groups = groupByDate(
    query.data ?? [],
    (conversation) => conversation.updated_at,
    new Date(query.dataUpdatedAt),
  ).map((group) => ({
    label: group.label,
    items: group.items.map(({ item: conversation, time }) => ({
      id: conversation.id,
      to: api.path(projectId, conversation.id),
      label: conversationTitle(conversation),
      description: api.describe(conversation),
      time,
    })),
  }));

  return {
    viewProps: {
      newConversationPath: api.path(projectId),
      status: status(),
      groups,
      onReload: () => void query.refetch(),
    },
  };
}
