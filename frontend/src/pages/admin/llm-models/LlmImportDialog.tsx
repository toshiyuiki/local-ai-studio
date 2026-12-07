import type { AdminLlmModel } from '../../../services/admin/types';
import LlmImportDialogView from './LlmImportDialogView';
import { useLlmImportDialogPresenter } from './useLlmImportDialogPresenter';

type Props = {
  fileName: string;
  onClose: () => void;
  onImported: (model: AdminLlmModel) => void;
};

// 取り込みのダイアログ（開いている間だけ描画するので、閉じると入力は捨てられる）
export default function LlmImportDialog(props: Props) {
  const { viewProps } = useLlmImportDialogPresenter(props);
  return <LlmImportDialogView {...viewProps} />;
}
