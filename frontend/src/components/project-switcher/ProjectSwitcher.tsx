import ProjectSwitcherView from './ProjectSwitcherView';
import { useProjectSwitcherPresenter } from './useProjectSwitcherPresenter';

// ヘッダーのプロジェクトの切り替え
export default function ProjectSwitcher() {
  const { viewProps } = useProjectSwitcherPresenter();
  return <ProjectSwitcherView {...viewProps} />;
}
