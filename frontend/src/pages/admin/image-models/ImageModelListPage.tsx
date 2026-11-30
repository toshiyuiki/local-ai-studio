import ImageModelListView from './ImageModelListView';
import { useImageModelListPresenter } from './useImageModelListPresenter';

// 画像生成モデル・LoRA の一覧（/admin/image-models）
export default function ImageModelListPage() {
  const { viewProps } = useImageModelListPresenter();
  return <ImageModelListView {...viewProps} />;
}
