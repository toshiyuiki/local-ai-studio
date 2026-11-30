import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, setUnauthorizedHandler } from '../../../src/api/client';
import {
  changePassword,
  fetchMe,
  isUnauthorizedError,
  login,
  logout,
  onSessionExpired,
} from '../../../src/services/auth/authApi';
import { ADMIN_ME, callsTo, noContent, stubApi, unauthorized } from '../../helpers/mockApi';

describe('authApi', () => {
  afterEach(() => {
    setUnauthorizedHandler(null);
  });

  it('fetchMe は GET /api/auth/me を呼び、自分の情報を返す', async () => {
    stubApi({ 'GET /api/auth/me': () => Response.json(ADMIN_ME) });
    await expect(fetchMe()).resolves.toEqual(ADMIN_ME);
  });

  it('login は、ログイン ID とパスワードを JSON で送る', async () => {
    const fetchMock = stubApi({ 'POST /api/auth/login': () => Response.json(ADMIN_ME) });

    await expect(login('taro', 'password123')).resolves.toEqual(ADMIN_ME);

    const [[, init]] = callsTo(fetchMock, 'POST /api/auth/login');
    expect(JSON.parse(String(init?.body))).toEqual({ login_id: 'taro', password: 'password123' });
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('logout は POST /api/auth/logout を Content-Type: application/json 付きで呼ぶ', async () => {
    const fetchMock = stubApi({ 'POST /api/auth/logout': () => noContent() });

    await expect(logout()).resolves.toBeUndefined();

    const calls = callsTo(fetchMock, 'POST /api/auth/logout');
    expect(calls).toHaveLength(1);
    expect(new Headers(calls[0][1]?.headers).get('Content-Type')).toBe('application/json');
  });

  it('changePassword は、今のパスワードと新しいパスワードを JSON で送る', async () => {
    const fetchMock = stubApi({ 'PUT /api/auth/password': () => noContent() });

    await changePassword('old-password', 'new-password');

    const [[, init]] = callsTo(fetchMock, 'PUT /api/auth/password');
    expect(JSON.parse(String(init?.body))).toEqual({
      current_password: 'old-password',
      new_password: 'new-password',
    });
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it.each([
    ['fetchMe', 'GET /api/auth/me', () => fetchMe()],
    ['login', 'POST /api/auth/login', () => login('admin', 'x')],
    ['logout', 'POST /api/auth/logout', () => logout()],
  ])('%s の 401 は、期限切れとして扱わない', async (_name, key, call) => {
    stubApi({ [key]: () => unauthorized() });
    const handler = vi.fn();
    onSessionExpired(handler);

    await expect(call()).rejects.toBeInstanceOf(ApiError);

    expect(handler).not.toHaveBeenCalled();
  });

  it('changePassword の 401 は、期限切れとして扱う', async () => {
    stubApi({ 'PUT /api/auth/password': () => unauthorized() });
    const handler = vi.fn();
    onSessionExpired(handler);

    await expect(changePassword('a', 'b')).rejects.toBeInstanceOf(ApiError);

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('onSessionExpired が返す関数を呼ぶと、登録が外れる', async () => {
    stubApi({ 'PUT /api/auth/password': () => unauthorized() });
    const handler = vi.fn();
    const unregister = onSessionExpired(handler);
    unregister();

    await expect(changePassword('a', 'b')).rejects.toBeInstanceOf(ApiError);

    expect(handler).not.toHaveBeenCalled();
  });

  it.each([
    [new ApiError(401, 'x'), true],
    [new ApiError(403, 'x'), false],
    [new TypeError('Failed to fetch'), false],
  ])('isUnauthorizedError(%o) は %s', (error, expected) => {
    expect(isUnauthorizedError(error)).toBe(expected);
  });
});
