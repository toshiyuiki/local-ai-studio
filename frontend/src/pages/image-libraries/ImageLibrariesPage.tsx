import ProjectFeatureView from '../../components/ProjectFeatureView';
import ImageLibrariesView from './ImageLibrariesView';
import { useImageLibrariesPresenter } from './useImageLibrariesPresenter';

// 画像ライブラリの画面（/projects/:projectId/image-libraries。16_screen_image_search.md の「8.」）。
// 画像検索が無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を表示する
export default function ImageLibrariesPage() {
  const { disabledViewProps, viewProps } = useImageLibrariesPresenter();
  if (disabledViewProps) {
    return <ProjectFeatureView {...disabledViewProps} />;
  }
  return <ImageLibrariesView {...viewProps} />;
}
