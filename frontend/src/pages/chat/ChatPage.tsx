import ConversationRenameDialog from '../../components/conversation/ConversationRenameDialog';
import ConversationView from '../../components/conversation/ConversationView';
import ProjectFeatureView from '../../components/ProjectFeatureView';
import { useChatPresenter } from './useChatPresenter';

// チャットの画面（/projects/:projectId/chat と /projects/:projectId/chat/:conversationId で同じ部品を使う）。
// チャットが無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を表示する
export default function ChatPage() {
  const { disabledViewProps, viewProps, renameDialog } = useChatPresenter();
  if (disabledViewProps) {
    return <ProjectFeatureView {...disabledViewProps} />;
  }
  return (
    <ConversationView
      {...viewProps}
      renameDialog={renameDialog && <ConversationRenameDialog {...renameDialog} />}
    />
  );
}
