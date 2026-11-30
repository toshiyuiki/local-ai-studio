import type { AdminKnowledgeBase } from '../../../services/admin/types';
import KnowledgeBaseCreateDialogView from './KnowledgeBaseCreateDialogView';
import { useKnowledgeBaseCreateDialogPresenter } from './useKnowledgeBaseCreateDialogPresenter';

type Props = {
  onClose: () => void;
  onCreated: (knowledgeBase: AdminKnowledgeBase) => void;
};

// ナレッジの追加のダイアログ（開いている間だけ描画するので、閉じると入力は捨てられる）
export default function KnowledgeBaseCreateDialog(props: Props) {
  const { viewProps } = useKnowledgeBaseCreateDialogPresenter(props);
  return <KnowledgeBaseCreateDialogView {...viewProps} />;
}
