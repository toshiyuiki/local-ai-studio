import ProjectLlmModelsSectionView from './ProjectLlmModelsSectionView';
import type { ProjectLlmModelsSectionProps } from './projectLlmModels';
import { useProjectLlmModelsPresenter } from './useProjectLlmModelsPresenter';

// プロジェクトの詳細の「利用できる LLM」の区画（Presenter と View をつなぐ）
export default function ProjectLlmModelsSection(props: ProjectLlmModelsSectionProps) {
  const { viewProps } = useProjectLlmModelsPresenter(props);
  return <ProjectLlmModelsSectionView {...viewProps} />;
}
