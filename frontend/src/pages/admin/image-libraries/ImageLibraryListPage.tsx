import ImageLibraryCreateDialog from './ImageLibraryCreateDialog';
import ImageLibraryListView from './ImageLibraryListView';
import { useImageLibraryListPresenter } from './useImageLibraryListPresenter';

// 画像ライブラリの一覧（/admin/image-libraries）
export default function ImageLibraryListPage() {
  const { viewProps, createDialogOpen, closeCreateDialog, handleCreated } =
    useImageLibraryListPresenter();
  return (
    <>
      <ImageLibraryListView {...viewProps} />
      {createDialogOpen && (
        <ImageLibraryCreateDialog onClose={closeCreateDialog} onCreated={handleCreated} />
      )}
    </>
  );
}
