import { Outlet } from 'react-router';
import LayoutBodyView from './LayoutBodyView';

// サイドバーのない画面の土台（`/`、パスワードの変更、「ページが見つかりません」）
export default function NoSidebarLayout() {
  return (
    <LayoutBodyView>
      <Outlet />
    </LayoutBodyView>
  );
}
