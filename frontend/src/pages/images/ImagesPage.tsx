import ProjectFeatureView from '../../components/ProjectFeatureView';
import ImagesView from './ImagesView';
import { useImagesPresenter } from './useImagesPresenter';

// 画像生成の画面（/projects/:projectId/images。14_screen_image.md の「3.」）。
// 画像生成が無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を表示する
export default function ImagesPage() {
  const { disabledViewProps, viewProps } = useImagesPresenter();
  if (disabledViewProps) {
    return <ProjectFeatureView {...disabledViewProps} />;
  }
  return <ImagesView {...viewProps} />;
}
