import { useNavigate } from 'react-router';
import { useAuth, useAuthenticatedUser } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { nameInitial } from '../../services/text/nameInitial';
import { THEME_OPTIONS } from '../../services/theme/themePreference';
import type { UserMenuViewProps } from './UserMenuView';

// ユーザーメニューの Presenter
export function useUserMenuPresenter(): { viewProps: UserMenuViewProps } {
  const { logout } = useAuth();
  const { user } = useAuthenticatedUser();
  const navigate = useNavigate();
  const { preference, setPreference } = useTheme();

  return {
    viewProps: {
      displayName: user.display_name,
      initial: nameInitial(user.display_name),
      // 「管理画面」を出すかは表示のためだけで、管理者の API の権限はサーバーが確かめる
      isAdmin: user.role === 'admin',
      onAdmin: () => navigate('/admin'),
      onUsage: () => navigate('/account/usage'),
      onPasswordChange: () => navigate('/account/password'),
      themeOptions: THEME_OPTIONS,
      theme: preference,
      onThemeChange: setPreference,
      // ログイン状態が消えると、RequireAuth がログイン画面へ移す。
      // TanStack Query のキャッシュは、AuthContext の logout が消す
      onLogout: () => void logout(),
    },
  };
}
