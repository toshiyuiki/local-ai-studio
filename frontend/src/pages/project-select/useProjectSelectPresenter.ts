import { useAuthenticatedUser } from '../../contexts/AuthContext';
import { projectPath } from '../../services/projects/features';
import { chooseProject, loadLastProjectId } from '../../services/projects/lastProject';
import type { ProjectSelectViewProps } from './ProjectSelectView';

type ProjectSelectPresenter = {
  /** 移る先のプロジェクトの画面。参加しているプロジェクトがなければ null */
  redirectTo: string | null;
  viewProps: ProjectSelectViewProps;
};

// `/` の Presenter（11_screen_user_project.md の「2.」）。
// 最後に使ったプロジェクトに参加していればそこへ、なければ一覧の先頭（名前の順）へ移る
export function useProjectSelectPresenter(): ProjectSelectPresenter {
  const { user, projects } = useAuthenticatedUser();
  const projectId = chooseProject(projects, loadLastProjectId());
  return {
    redirectTo: projectId === null ? null : projectPath(projectId),
    viewProps: { isAdmin: user.role === 'admin' },
  };
}
