import ProjectFeatureView from '../../components/ProjectFeatureView';
import ImageSearchView from './ImageSearchView';
import { useImageSearchPresenter } from './useImageSearchPresenter';

// 画像検索の画面（/projects/:projectId/image-search。16_screen_image_search.md の「4.」）。
// 画像検索が無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を表示する
export default function ImageSearchPage() {
  const { disabledViewProps, viewProps } = useImageSearchPresenter();
  if (disabledViewProps) {
    return <ProjectFeatureView {...disabledViewProps} />;
  }
  return <ImageSearchView {...viewProps} />;
}
