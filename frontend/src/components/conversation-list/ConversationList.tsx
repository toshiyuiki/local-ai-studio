import type { ConversationKind } from '../../services/conversation/types';
import ConversationListView from './ConversationListView';
import { useConversationListPresenter } from './useConversationListPresenter';

type Props = {
  projectId: number;
  /** 会話の種類（チャットの画面ならチャット、RAG の画面なら RAG の会話を出す） */
  kind: ConversationKind;
};

// 会話の一覧（ProjectLayout が、チャット・RAG の画面のときだけ、右のカラム「会話の履歴」に出す。17_screen_layout.md の「4.」）
export default function ConversationList({ projectId, kind }: Props) {
  const { viewProps } = useConversationListPresenter(projectId, kind);
  return <ConversationListView {...viewProps} />;
}
