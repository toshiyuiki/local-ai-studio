import { Navigate } from 'react-router';
import ProjectSelectView from './ProjectSelectView';
import { useProjectSelectPresenter } from './useProjectSelectPresenter';

// `/`：最後に使ったプロジェクトへ移る。参加しているプロジェクトがなければ、その旨を表示する
export default function ProjectSelectPage() {
  const { redirectTo, viewProps } = useProjectSelectPresenter();
  if (redirectTo !== null) {
    return <Navigate to={redirectTo} replace />;
  }
  return <ProjectSelectView {...viewProps} />;
}
