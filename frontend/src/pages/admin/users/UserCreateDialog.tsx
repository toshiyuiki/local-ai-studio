import type { AdminUser } from '../../../services/admin/types';
import UserCreateDialogView from './UserCreateDialogView';
import { useUserCreateDialogPresenter } from './useUserCreateDialogPresenter';

type Props = {
  onClose: () => void;
  onCreated: (user: AdminUser) => void;
};

// ユーザーの追加のダイアログ（開いている間だけ描画するので、閉じると入力は捨てられる）
export default function UserCreateDialog(props: Props) {
  const { viewProps } = useUserCreateDialogPresenter(props);
  return <UserCreateDialogView {...viewProps} />;
}
