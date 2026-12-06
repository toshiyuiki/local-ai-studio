import ProjectAssignmentSectionView from './ProjectAssignmentSectionView';
import type { ProjectAssignmentSectionProps } from './projectAssignments';
import { useProjectAssignmentPresenter } from './useProjectAssignmentPresenter';

// プロジェクトの詳細の「利用できるナレッジ」「利用できる画像ライブラリ」の区画
// （Presenter と View をつなぐ）
export default function ProjectAssignmentSection(props: ProjectAssignmentSectionProps) {
  const { viewProps } = useProjectAssignmentPresenter(props);
  return <ProjectAssignmentSectionView {...viewProps} />;
}
