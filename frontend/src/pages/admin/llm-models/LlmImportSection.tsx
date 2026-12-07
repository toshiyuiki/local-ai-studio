import type { AdminLlmModel } from '../../../services/admin/types';
import LlmImportDialog from './LlmImportDialog';
import LlmImportSectionView from './LlmImportSectionView';
import { useLlmImportSectionPresenter } from './useLlmImportSectionPresenter';

type Props = {
  /** 取り込めたとき（LLM の一覧の上にお知らせを出す） */
  onImported: (model: AdminLlmModel) => void;
};

// 「ファイルから取り込む」の区画（12_screen_chat.md の「8.」）
export default function LlmImportSection({ onImported }: Props) {
  const { viewProps, importingFileName, closeDialog } = useLlmImportSectionPresenter();
  return (
    <LlmImportSectionView
      {...viewProps}
      dialog={
        importingFileName && (
          <LlmImportDialog
            // ファイルごとに作り直す（入力の案をファイルから作り直すため）
            key={importingFileName}
            fileName={importingFileName}
            onClose={closeDialog}
            onImported={(model) => {
              closeDialog();
              onImported(model);
            }}
          />
        )
      }
    />
  );
}
