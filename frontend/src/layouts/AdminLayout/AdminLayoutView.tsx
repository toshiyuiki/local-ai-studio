import type { ReactNode } from 'react';
import Sidebar, { type SidebarItem } from '../../components/Sidebar';
import Message from '../../components/ui/Message';
import LayoutBodyView from '../LayoutBodyView';

/** 管理のメニュー */
const ADMIN_MENU_ITEMS: readonly SidebarItem[] = [
  { to: '/admin', label: 'システムの状態', end: true, icon: 'monitor_heart' },
  { to: '/admin/users', label: 'ユーザー', icon: 'group' },
  { to: '/admin/projects', label: 'プロジェクト', icon: 'folder' },
  { to: '/admin/llm-models', label: 'LLM', icon: 'smart_toy' },
  { to: '/admin/image-models', label: '画像生成モデル', icon: 'palette' },
  { to: '/admin/knowledge-bases', label: 'ナレッジ', icon: 'menu_book' },
  { to: '/admin/image-libraries', label: '画像ライブラリ', icon: 'photo_library' },
  { to: '/admin/usage', label: '利用状況', icon: 'bar_chart' },
  { to: '/admin/audit-logs', label: '操作ログ', icon: 'history' },
];

export type AdminLayoutViewProps = {
  /** 管理者か（管理者でなければ、権限がない旨を表示し、サイドバーを出さない） */
  isAdmin: boolean;
  /** 管理者のときに表示する中身（管理画面） */
  children?: ReactNode;
};

// /admin の土台の表示：管理のメニュー（サイドバー）とメイン
export default function AdminLayoutView({ isAdmin, children }: AdminLayoutViewProps) {
  if (!isAdmin) {
    return (
      <LayoutBodyView>
        <Message kind="error">この画面を表示する権限がありません</Message>
      </LayoutBodyView>
    );
  }
  return (
    <LayoutBodyView sidebar={<Sidebar label="管理メニュー" items={ADMIN_MENU_ITEMS} />}>
      {children}
    </LayoutBodyView>
  );
}
