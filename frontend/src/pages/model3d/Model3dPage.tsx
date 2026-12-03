import ProjectFeatureView from '../../components/ProjectFeatureView';
import Model3dView from './Model3dView';
import { useModel3dPresenter } from './useModel3dPresenter';

// 3D モデルの画面（/projects/:projectId/model3d/:itemId?。18_screen_model3d.md）。
// 3D モデルが無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を表示する
export default function Model3dPage() {
  const { disabledViewProps, viewProps } = useModel3dPresenter();
  if (disabledViewProps) {
    return <ProjectFeatureView {...disabledViewProps} />;
  }
  return <Model3dView {...viewProps} />;
}
