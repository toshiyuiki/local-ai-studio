import { Outlet } from 'react-router';
import AdminLayoutView from './AdminLayoutView';
import { useAdminLayoutPresenter } from './useAdminLayoutPresenter';

// /admin の土台（管理者かの確認、管理のメニュー）。
// 管理者でないときは、管理画面を描画しない（管理者の API も呼ばない）
export default function AdminLayout() {
  const { viewProps } = useAdminLayoutPresenter();
  return <AdminLayoutView {...viewProps}>{viewProps.isAdmin && <Outlet />}</AdminLayoutView>;
}
