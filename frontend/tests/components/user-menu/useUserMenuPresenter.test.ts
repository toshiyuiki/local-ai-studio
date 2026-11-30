import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUserMenuPresenter } from '../../../src/components/user-menu/useUserMenuPresenter';
import { useAuth, useAuthenticatedUser } from '../../../src/contexts/AuthContext';
import { useTheme } from '../../../src/contexts/ThemeContext';
import { THEME_OPTIONS } from '../../../src/services/theme/themePreference';
import { ADMIN_ME, USER_ME } from '../../helpers/mockApi';
import { authValue } from '../../helpers/mockAuth';

const { navigate, setPreference } = vi.hoisted(() => ({
  navigate: vi.fn(),
  setPreference: vi.fn(),
}));

vi.mock('../../../src/contexts/AuthContext', () => ({
  useAuth: vi.fn(),
  useAuthenticatedUser: vi.fn(),
}));
vi.mock('../../../src/contexts/ThemeContext', () => ({
  useTheme: vi.fn(),
}));
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  useNavigate: () => navigate,
}));

describe('useUserMenuPresenter', () => {
  const auth = authValue({ status: 'authenticated', ...ADMIN_ME });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue(auth);
    vi.mocked(useAuthenticatedUser).mockReturnValue(ADMIN_ME);
    vi.mocked(useTheme).mockReturnValue({ preference: 'light', setPreference });
  });

  it('テーマの選択肢・今の選択を渡し、選ぶと setPreference を呼ぶ', () => {
    const { result } = renderHook(() => useUserMenuPresenter());

    expect(result.current.viewProps.themeOptions).toBe(THEME_OPTIONS);
    expect(result.current.viewProps.theme).toBe('light');
    result.current.viewProps.onThemeChange('system');
    expect(setPreference).toHaveBeenCalledWith('system');
  });

  it('管理者のときは、表示名・頭文字と isAdmin: true を渡す', () => {
    const { result } = renderHook(() => useUserMenuPresenter());

    expect(result.current.viewProps.displayName).toBe('管理者さん');
    expect(result.current.viewProps.initial).toBe('管');
    expect(result.current.viewProps.isAdmin).toBe(true);
  });

  it('一般ユーザーのときは isAdmin: false を渡す', () => {
    vi.mocked(useAuthenticatedUser).mockReturnValue(USER_ME);

    const { result } = renderHook(() => useUserMenuPresenter());

    expect(result.current.viewProps.displayName).toBe('山田太郎');
    expect(result.current.viewProps.initial).toBe('山');
    expect(result.current.viewProps.isAdmin).toBe(false);
  });

  it('「管理画面」では、/admin へ移る', () => {
    const { result } = renderHook(() => useUserMenuPresenter());

    result.current.viewProps.onAdmin();

    expect(navigate).toHaveBeenCalledWith('/admin');
  });

  it('「パスワードの変更」では、パスワードの変更画面へ移る', () => {
    const { result } = renderHook(() => useUserMenuPresenter());

    result.current.viewProps.onPasswordChange();

    expect(navigate).toHaveBeenCalledWith('/account/password');
  });

  it('「利用状況」では、自分の利用状況の画面へ移る', () => {
    const { result } = renderHook(() => useUserMenuPresenter());

    result.current.viewProps.onUsage();

    expect(navigate).toHaveBeenCalledWith('/account/usage');
  });

  it('「ログアウト」では、ログアウトする', () => {
    const { result } = renderHook(() => useUserMenuPresenter());

    result.current.viewProps.onLogout();

    expect(auth.logout).toHaveBeenCalledTimes(1);
  });
});
