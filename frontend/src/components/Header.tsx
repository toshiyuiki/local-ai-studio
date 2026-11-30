import { Link } from 'react-router';
import ProjectSwitcher from './project-switcher/ProjectSwitcher';
import Icon from './ui/Icon';
import UserMenu from './user-menu/UserMenu';

export default function Header() {
  return (
    <header className="header">
      <div className="header__start">
        {/* ロゴ（アクセントのグラデーションの四角とアイコン）とサービス名。03_ui_policy.md の「4.」 */}
        <Link to="/" className="header__title">
          <span className="logo-mark">
            <Icon name="comic_bubble" />
          </span>
          ローカルAIスタジオ
        </Link>
        {/* プロジェクトの切り替え（サービス名の右） */}
        <ProjectSwitcher />
      </div>
      <div className="header__actions">
        <UserMenu />
      </div>
    </header>
  );
}
