import { useUserMenuPresenter } from './useUserMenuPresenter';
import UserMenuView from './UserMenuView';

// ヘッダーのユーザーメニュー
export default function UserMenu() {
  const { viewProps } = useUserMenuPresenter();
  return <UserMenuView {...viewProps} />;
}
