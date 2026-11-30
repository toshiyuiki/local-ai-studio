import { Outlet } from 'react-router';
import ConversationList from '../../components/conversation-list/ConversationList';
import type { ProjectOutletContext } from './projectOutletContext';
import ProjectLayoutView from './ProjectLayoutView';
import { useProjectLayoutPresenter } from './useProjectLayoutPresenter';

// /projects/:projectId の土台（プロジェクトの取得、機能のメニュー）。
// チャット・RAG の画面のときだけ、右のカラムに会話の一覧を出す（17_screen_layout.md の「4.」）
export default function ProjectLayout() {
  const { viewProps, project, conversationListKind } = useProjectLayoutPresenter();
  const context: ProjectOutletContext | null = project ? { project } : null;
  return (
    <ProjectLayoutView
      {...viewProps}
      conversationList={
        project && conversationListKind ? (
          <ConversationList projectId={project.id} kind={conversationListKind} />
        ) : null
      }
    >
      {/* プロジェクトが変わったら、機能の画面を作り直す（入力・作成中の応答をほかのプロジェクトへ持ち越さない） */}
      {context && <Outlet key={context.project.id} context={context} />}
    </ProjectLayoutView>
  );
}
