import { useParams } from 'react-router';
import ImageLibraryDetailView from './ImageLibraryDetailView';
import LibraryImagesSection from './LibraryImagesSection';
import { useImageLibraryDetailPresenter } from './useImageLibraryDetailPresenter';

function ImageLibraryDetailContent() {
  const { viewProps, images } = useImageLibraryDetailPresenter();
  return (
    <ImageLibraryDetailView
      {...viewProps}
      imagesSection={images && <LibraryImagesSection {...images} />}
    />
  );
}

// 画像ライブラリの詳細・変更・画像・アーカイブ（/admin/image-libraries/:libraryId）。
// ほかの画像ライブラリの詳細へ移ったときに入力や登録の結果が残らないように、画像ライブラリごとに作り直す
export default function ImageLibraryDetailPage() {
  const { libraryId } = useParams();
  return <ImageLibraryDetailContent key={libraryId} />;
}
