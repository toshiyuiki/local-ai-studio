import type { ProjectImageLibrariesSectionProps } from './projectImageLibraries';
import ProjectImageLibrariesSectionView from './ProjectImageLibrariesSectionView';
import { useProjectImageLibrariesPresenter } from './useProjectImageLibrariesPresenter';

// プロジェクトの詳細の「利用できる画像ライブラリ」の区画（Presenter と View をつなぐ）
export default function ProjectImageLibrariesSection(props: ProjectImageLibrariesSectionProps) {
  const { viewProps } = useProjectImageLibrariesPresenter(props);
  return <ProjectImageLibrariesSectionView {...viewProps} />;
}
