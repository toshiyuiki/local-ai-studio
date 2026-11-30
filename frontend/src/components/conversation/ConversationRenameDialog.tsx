import type { ConversationKind } from '../../services/conversation/types';
import ConversationRenameDialogView from './ConversationRenameDialogView';
import { useConversationRenameDialogPresenter } from './useConversationRenameDialogPresenter';

export type ConversationRenameDialogProps = {
  /** 会話の種類（チャット・RAG） */
  kind: ConversationKind;
  projectId: number;
  conversationId: number;
  /** 今のタイトル（ないときは空文字） */
  initialTitle: string;
  onClose: () => void;
};

// 会話のタイトルの変更のダイアログ（チャット・RAG チャットで共通）
export default function ConversationRenameDialog(props: ConversationRenameDialogProps) {
  const { viewProps } = useConversationRenameDialogPresenter(props);
  return <ConversationRenameDialogView {...viewProps} />;
}
