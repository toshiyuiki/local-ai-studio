import { Outlet } from 'react-router';
import Header from '../components/Header';

// 画面の土台：ヘッダー（上）と、その下の領域を配置する。
// 下の領域（サイドバー・メイン・右のカラム）は、画面ごとの土台（ProjectLayout・AdminLayout・NoSidebarLayout）が描画する
export default function AppLayout() {
  return (
    <div className="app-layout">
      <Header />
      <div className="app-layout__body">
        <Outlet />
      </div>
    </div>
  );
}
