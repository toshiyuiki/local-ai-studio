import ConversationRenameDialog from '../../components/conversation/ConversationRenameDialog';
import ConversationView from '../../components/conversation/ConversationView';
import ProjectFeatureView from '../../components/ProjectFeatureView';
import { useRagPresenter } from './useRagPresenter';

// RAG チャットの画面（/projects/:projectId/rag と /projects/:projectId/rag/:conversationId で同じ部品を使う）。
// 作りはチャットの画面と同じ（13_screen_rag.md の「3.」）。
// RAG が無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を表示する
export default function RagPage() {
  const { disabledViewProps, viewProps, renameDialog } = useRagPresenter();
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
