import type { AdminProject } from '../../../services/admin/types';
import ProjectCreateDialogView from './ProjectCreateDialogView';
import { useProjectCreateDialogPresenter } from './useProjectCreateDialogPresenter';

type Props = {
  onClose: () => void;
  onCreated: (project: AdminProject) => void;
};

// プロジェクトの追加のダイアログ（開いている間だけ描画するので、閉じると入力は捨てられる）
export default function ProjectCreateDialog(props: Props) {
  const { viewProps } = useProjectCreateDialogPresenter(props);
  return <ProjectCreateDialogView {...viewProps} />;
}
