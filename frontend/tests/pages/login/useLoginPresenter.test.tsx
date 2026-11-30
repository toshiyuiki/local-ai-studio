import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useAuth, type AuthState } from '../../../src/contexts/AuthContext';
import { SESSION_EXPIRED_MESSAGE } from '../../../src/pages/login/loginMessages';
import { useLoginPresenter } from '../../../src/pages/login/useLoginPresenter';
import { ADMIN_ME } from '../../helpers/mockApi';
import { authValue } from '../../helpers/mockAuth';

vi.mock('../../../src/contexts/AuthContext', () => ({ useAuth: vi.fn() }));

const LOGGED_OUT: AuthState = { status: 'unauthenticated', reason: 'initial' };

/** ログイン画面を、指定した location.state で開いたとして Presenter を動かす */
function renderPresenter(locationState?: unknown) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[{ pathname: '/login', state: locationState }]}>
      {children}
    </MemoryRouter>
  );
  return renderHook(() => useLoginPresenter(), { wrapper });
}

/** ログイン ID とパスワードを入力する */
function fillIn(result: ReturnType<typeof renderPresenter>['result'], id: string, pw: string) {
  act(() => result.current.viewProps.onLoginIdChange(id));
  act(() => result.current.viewProps.onPasswordChange(pw));
}

describe('useLoginPresenter', () => {
  let auth: ReturnType<typeof authValue>;

  beforeEach(() => {
    auth = authValue(LOGGED_OUT);
    vi.mocked(useAuth).mockImplementation(() => auth);
  });

  it('ログインしていなければ、移る先は null で、お知らせもない', () => {
    const { result } = renderPresenter();

    expect(result.current.redirectTo).toBeNull();
    expect(result.current.viewProps.infoMessage).toBeNull();
    expect(result.current.viewProps.errorMessage).toBeNull();
  });

  it('ログイン ID とパスワードの両方を入力するまで、送信できない', () => {
    const { result } = renderPresenter();
    expect(result.current.viewProps.canSubmit).toBe(false);

    act(() => result.current.viewProps.onLoginIdChange('admin'));
    expect(result.current.viewProps.canSubmit).toBe(false);

    act(() => result.current.viewProps.onPasswordChange('password123'));
    expect(result.current.viewProps.canSubmit).toBe(true);
  });

  it('入力していないときに送信しても、ログインしない', () => {
    const { result } = renderPresenter();

    act(() => result.current.viewProps.onSubmit());

    expect(auth.login).not.toHaveBeenCalled();
  });

  it('送信すると、入力したログイン ID とパスワードでログインし、その間は送信中になる', async () => {
    let resolveLogin: () => void = () => {};
    auth.login = vi.fn(() => new Promise<void>((resolve) => (resolveLogin = resolve)));
    const { result } = renderPresenter();
    fillIn(result, 'taro', 'password123');

    act(() => result.current.viewProps.onSubmit());

    expect(auth.login).toHaveBeenCalledWith('taro', 'password123');
    expect(result.current.viewProps.submitting).toBe(true);
    expect(result.current.viewProps.canSubmit).toBe(false);

    // 送信中にもう一度送信しても、ログインは1回だけ
    act(() => result.current.viewProps.onSubmit());
    expect(auth.login).toHaveBeenCalledTimes(1);

    await act(async () => resolveLogin());
  });

  it('ID・パスワードの誤り（401）のときは、API のメッセージを表示し、パスワードを空にする', async () => {
    auth.login = vi.fn(() =>
      Promise.reject(new ApiError(401, 'x', { detail: 'ログイン ID またはパスワードが違います' })),
    );
    const { result } = renderPresenter();
    fillIn(result, 'admin', 'wrong-password');

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() =>
      expect(result.current.viewProps.errorMessage).toBe('ログイン ID またはパスワードが違います'),
    );
    expect(result.current.viewProps.password).toBe('');
    expect(result.current.viewProps.loginId).toBe('admin');
    expect(result.current.viewProps.submitting).toBe(false);
    expect(result.current.redirectTo).toBeNull();
  });

  it('サーバーのエラー（500）のときは、エラー番号を表示し、パスワードは残す', async () => {
    auth.login = vi.fn(() => Promise.reject(new ApiError(500, 'x')));
    const { result } = renderPresenter();
    fillIn(result, 'admin', 'password123');

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() =>
      expect(result.current.viewProps.errorMessage).toBe('ログインできませんでした（500）'),
    );
    expect(result.current.viewProps.password).toBe('password123');
  });

  it('期限切れでログイン画面へ移ったときは、お知らせを表示する。エラーを表示する間は出さない', async () => {
    auth = authValue({ status: 'unauthenticated', reason: 'expired' });
    auth.login = vi.fn(() => Promise.reject(new ApiError(401, 'x')));
    const { result } = renderPresenter();

    expect(result.current.viewProps.infoMessage).toBe(SESSION_EXPIRED_MESSAGE);

    fillIn(result, 'admin', 'wrong-password');
    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(result.current.viewProps.errorMessage).not.toBeNull());
    expect(result.current.viewProps.infoMessage).toBeNull();
  });

  it('ログアウトしたときは、期限切れのお知らせを出さない', () => {
    auth = authValue({ status: 'unauthenticated', reason: 'logout' });
    const { result } = renderPresenter();
    expect(result.current.viewProps.infoMessage).toBeNull();
  });

  it('ログイン中は、もとの画面へ移る', () => {
    auth = authValue({ status: 'authenticated', ...ADMIN_ME });
    const { result } = renderPresenter({ from: '/chat' });
    expect(result.current.redirectTo).toBe('/chat');
  });

  it('ログイン中で、もとの画面がないときは / へ移る', () => {
    auth = authValue({ status: 'authenticated', ...ADMIN_ME });
    const { result } = renderPresenter();
    expect(result.current.redirectTo).toBe('/');
  });
});
