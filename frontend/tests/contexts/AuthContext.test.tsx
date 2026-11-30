import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../../src/contexts/AuthContext';
import * as authApi from '../../src/services/auth/authApi';
import { ADMIN_ME, USER_ME } from '../helpers/mockApi';
import { createTestQueryClient } from '../helpers/queryClient';

vi.mock('../../src/services/auth/authApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/auth/authApi')>()),
  fetchMe: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
}));

const CACHED_KEY = ['admin', 'users'];

/** AuthProvider を動かし、ログイン状態の確認が終わるまで待つ */
async function renderAuth(client: QueryClient) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  );
  const hook = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(hook.result.current.state.status).not.toBe('loading'));
  return hook;
}

describe('AuthContext（TanStack Query のキャッシュ・自分の情報の取り直し）', () => {
  let client: QueryClient;

  beforeEach(() => {
    vi.mocked(authApi.fetchMe).mockReset().mockResolvedValue(ADMIN_ME);
    vi.mocked(authApi.login).mockReset().mockResolvedValue(USER_ME);
    vi.mocked(authApi.logout).mockReset().mockResolvedValue(undefined);
    client = createTestQueryClient();
    client.setQueryData(CACHED_KEY, ['前のユーザーのデータ']);
  });

  it('ログアウトすると、キャッシュを消す（前のユーザーのデータを見せない）', async () => {
    const { result } = await renderAuth(client);

    await act(() => result.current.logout());

    expect(result.current.state.status).toBe('unauthenticated');
    expect(client.getQueryData(CACHED_KEY)).toBeUndefined();
  });

  it('ログインに成功すると、キャッシュを消す（期限切れのあとに別のユーザーでログインし直したとき）', async () => {
    vi.mocked(authApi.fetchMe).mockRejectedValue(new Error('ログインしていない扱いにはしない'));
    const { result } = await renderAuth(client);

    await act(() => result.current.login('taro', 'password123'));

    expect(result.current.state).toMatchObject({ status: 'authenticated', user: USER_ME.user });
    expect(client.getQueryData(CACHED_KEY)).toBeUndefined();
  });

  it('refreshMe は、同じユーザーのときだけログイン状態を更新する', async () => {
    const { result } = await renderAuth(client);
    const renamed = { ...ADMIN_ME, user: { ...ADMIN_ME.user, display_name: '新しい名前' } };

    vi.mocked(authApi.fetchMe).mockResolvedValue(renamed);
    await act(() => result.current.refreshMe());
    expect(result.current.state).toMatchObject({ user: { display_name: '新しい名前' } });

    // 取り直しの間に、別のユーザーでログインし直したときなどは上書きしない
    vi.mocked(authApi.fetchMe).mockResolvedValue(USER_ME);
    await act(() => result.current.refreshMe());
    expect(result.current.state).toMatchObject({ user: { id: ADMIN_ME.user.id } });
  });
});
