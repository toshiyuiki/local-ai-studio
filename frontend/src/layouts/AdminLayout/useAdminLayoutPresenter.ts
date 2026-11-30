import { useAuthenticatedUser } from '../../contexts/AuthContext';
import type { AdminLayoutViewProps } from './AdminLayoutView';

// /admin の土台の Presenter。管理者かどうかの確認は表示のためだけで、管理者の API の権限はサーバーが確かめる
export function useAdminLayoutPresenter(): { viewProps: Omit<AdminLayoutViewProps, 'children'> } {
  const { user } = useAuthenticatedUser();
  return { viewProps: { isAdmin: user.role === 'admin' } };
}
