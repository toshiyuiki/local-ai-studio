import type { ProjectKnowledgeBasesSectionProps } from './projectKnowledgeBases';
import ProjectKnowledgeBasesSectionView from './ProjectKnowledgeBasesSectionView';
import { useProjectKnowledgeBasesPresenter } from './useProjectKnowledgeBasesPresenter';

// プロジェクトの詳細の「利用できるナレッジ」の区画（Presenter と View をつなぐ）
export default function ProjectKnowledgeBasesSection(props: ProjectKnowledgeBasesSectionProps) {
  const { viewProps } = useProjectKnowledgeBasesPresenter(props);
  return <ProjectKnowledgeBasesSectionView {...viewProps} />;
}
