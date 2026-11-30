import type { ImageUploadDialogProps } from './imageUploadDialogProps';
import ImageUploadDialogView from './ImageUploadDialogView';
import { useImageUploadDialogPresenter } from './useImageUploadDialogPresenter';

// 画像の追加のダイアログ（開いている間だけ描画するので、閉じると選んだファイルと結果は捨てられる）
export default function ImageUploadDialog(props: ImageUploadDialogProps) {
  const { viewProps } = useImageUploadDialogPresenter(props);
  return <ImageUploadDialogView {...viewProps} />;
}
