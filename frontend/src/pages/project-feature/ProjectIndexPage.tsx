import { Navigate } from 'react-router';
import ProjectFeatureView from '../../components/ProjectFeatureView';
import { useProjectIndexPresenter } from './useProjectIndexPresenter';

// /projects/:projectId：そのプロジェクトの最初の機能へ移る
export default function ProjectIndexPage() {
  const { redirectTo, viewProps } = useProjectIndexPresenter();
  if (redirectTo !== null) {
    return <Navigate to={redirectTo} replace />;
  }
  return <ProjectFeatureView {...viewProps} />;
}
