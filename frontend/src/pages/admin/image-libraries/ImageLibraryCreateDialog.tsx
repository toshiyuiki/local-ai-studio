import type { ImageLibrary } from '../../../services/admin/types';
import ImageLibraryCreateDialogView from './ImageLibraryCreateDialogView';
import { useImageLibraryCreateDialogPresenter } from './useImageLibraryCreateDialogPresenter';

type Props = {
  onClose: () => void;
  onCreated: (library: ImageLibrary) => void;
};

// 画像ライブラリの追加のダイアログ（開いている間だけ描画するので、閉じると入力は捨てられる）
export default function ImageLibraryCreateDialog(props: Props) {
  const { viewProps } = useImageLibraryCreateDialogPresenter(props);
  return <ImageLibraryCreateDialogView {...viewProps} />;
}
