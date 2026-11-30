import ImageUploadDialog from './ImageUploadDialog';
import LibraryImagesSectionView from './LibraryImagesSectionView';
import type { LibraryImagesSectionProps } from './libraryImages';
import { useLibraryImagesPresenter } from './useLibraryImagesPresenter';

// 画像ライブラリの詳細の「画像」の区画（Presenter と View をつなぎ、画像の追加のダイアログを出す）
export default function LibraryImagesSection(props: LibraryImagesSectionProps) {
  const { viewProps, uploadDialog } = useLibraryImagesPresenter(props);
  return (
    <>
      <LibraryImagesSectionView {...viewProps} />
      {uploadDialog && <ImageUploadDialog {...uploadDialog} />}
    </>
  );
}
