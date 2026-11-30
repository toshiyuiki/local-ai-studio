import { useMatch, useNavigate } from 'react-router';
import { useAuthenticatedUser } from '../../contexts/AuthContext';
import { projectSwitchPath } from '../../services/projects/features';
import { parseRouteId } from '../../services/routing/routeParams';
import type { ProjectSwitcherViewProps } from './ProjectSwitcherView';

// ヘッダーのプロジェクトの切り替えの Presenter（11_screen_user_project.md の「2.」）
// 一覧は GET /api/auth/me の projects（参加しているアーカイブされていないプロジェクト、名前の順）を使う
export function useProjectSwitcherPresenter(): { viewProps: ProjectSwitcherViewProps } {
  const { projects } = useAuthenticatedUser();
  const navigate = useNavigate();
  // プロジェクトの画面（/projects/:projectId 以下）を開いているときだけ一致する
  const match = useMatch('/projects/:projectId/*');
  const currentId = match ? parseRouteId(match.params.projectId) : null;
  // /projects/{id}/ のあとの最初の部分（chat・images・image-libraries など）
  const currentPath = match?.params['*']?.split('/')[0];
  const current = projects.find((project) => project.id === currentId) ?? null;

  function label(): string {
    if (projects.length === 0) return 'プロジェクトがありません';
    return current?.name ?? 'プロジェクトを選択';
  }

  function select(projectId: number) {
    const target = projects.find((project) => project.id === projectId);
    if (!target) return;
    // 同じ機能（または画像ライブラリ）の画面へ移る。移った先で使えなければ、そのプロジェクトの最初の機能へ移る
    // （/projects/{id} が最初の機能へ移す。17_screen_layout.md の「3.」）
    navigate(projectSwitchPath(projectId, target.features, currentPath));
  }

  return {
    viewProps: {
      label: label(),
      disabled: projects.length === 0,
      items: projects.map((project) => ({
        id: project.id,
        name: project.name,
        selected: project.id === current?.id,
      })),
      onSelect: select,
    },
  };
}
