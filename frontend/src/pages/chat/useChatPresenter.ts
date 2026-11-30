import {
  useConversationScreen,
  type ConversationScreen,
} from '../../components/conversation/useConversationScreen';
import { useProjectOutletContext } from '../../layouts/ProjectLayout/projectOutletContext';
import { CHAT_CONVERSATIONS } from '../../services/conversation/conversationKinds';

// チャットの画面の Presenter（12_screen_chat.md の「3.」「4.」）。
// 会話の画面の処理（送信・停止・アドレスの置き換えなど）は、RAG チャットと共通のフック（useConversationScreen）にある。
// 画面での確認は表示のためだけで、メンバー・機能・会話の持ち主はサーバーが確かめる
export function useChatPresenter(): Omit<ConversationScreen, 'scope'> {
  const { project } = useProjectOutletContext();
  const { disabledViewProps, viewProps, renameDialog } = useConversationScreen({
    project,
    api: CHAT_CONVERSATIONS,
    createInput: null,
  });
  return { disabledViewProps, viewProps, renameDialog };
}
