import { useProjectOutletContext } from '../../layouts/ProjectLayout/projectOutletContext';
import { firstEnabledFeature, projectPath } from '../../services/projects/features';
import type { ProjectFeatureViewProps } from '../../components/ProjectFeatureView';

/** 有効な機能が1つもないときの文言 */
export const NO_FEATURE_MESSAGE = 'このプロジェクトで使える機能がありません';

type ProjectIndexPresenter = {
  /** 移る先（有効な機能のうち最初のもの）。有効な機能がなければ null */
  redirectTo: string | null;
  viewProps: ProjectFeatureViewProps;
};

// /projects/:projectId だけを開いたときの Presenter。
// 有効な機能のうち最初のもの（チャット → 画像生成 → RAG → 画像検索の順）へ移る
export function useProjectIndexPresenter(): ProjectIndexPresenter {
  const { project } = useProjectOutletContext();
  const first = firstEnabledFeature(project.features);
  return {
    redirectTo: first ? projectPath(project.id, first.key) : null,
    viewProps: { title: project.name, message: NO_FEATURE_MESSAGE },
  };
}
