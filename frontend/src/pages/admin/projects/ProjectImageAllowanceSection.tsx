import ProjectImageAllowanceSectionView from './ProjectImageAllowanceSectionView';
import type { ProjectImageAllowanceSectionProps } from './projectImageAllowances';
import { useProjectImageAllowancePresenter } from './useProjectImageAllowancePresenter';

// プロジェクトの詳細の「利用できる画像生成モデル」「利用できる LoRA」の区画
// （Presenter と View をつなぐ）
export default function ProjectImageAllowanceSection(props: ProjectImageAllowanceSectionProps) {
  const { viewProps } = useProjectImageAllowancePresenter(props);
  return <ProjectImageAllowanceSectionView {...viewProps} />;
}
