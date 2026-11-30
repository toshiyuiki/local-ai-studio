import { afterEach, describe, expect, it, vi } from 'vitest';
import { setUnauthorizedHandler } from '../../../src/api/client';
import { onSessionExpired } from '../../../src/services/auth/authApi';
import {
  createUser,
  fetchUser,
  fetchUsers,
  updateUser,
} from '../../../src/services/admin/usersApi';
import { callsTo, stubApi, unauthorized } from '../../helpers/mockApi';
import { ADMIN_USER, ADMIN_USER_DETAIL } from '../../helpers/adminFixtures';

describe('usersApi', () => {
  afterEach(() => {
    setUnauthorizedHandler(null);
  });

  it('fetchUsers は GET /api/admin/users を呼ぶ', async () => {
    stubApi({ 'GET /api/admin/users': () => Response.json([ADMIN_USER]) });
    await expect(fetchUsers()).resolves.toEqual([ADMIN_USER]);
  });

  it('createUser は、入力を JSON で POST する', async () => {
    const fetchMock = stubApi({
      'POST /api/admin/users': () => Response.json(ADMIN_USER, { status: 201 }),
    });
    const body = {
      login_id: 'yamada',
      display_name: '山田',
      password: 'password123',
      role: 'user',
    } as const;

    await expect(createUser(body)).resolves.toEqual(ADMIN_USER);

    const [[, init]] = callsTo(fetchMock, 'POST /api/admin/users');
    expect(JSON.parse(String(init?.body))).toEqual(body);
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('fetchUser は GET /api/admin/users/{id} を呼ぶ', async () => {
    stubApi({ 'GET /api/admin/users/2': () => Response.json(ADMIN_USER_DETAIL) });
    await expect(fetchUser(2)).resolves.toEqual(ADMIN_USER_DETAIL);
  });

  it('updateUser は、変えた項目だけを PATCH で送る', async () => {
    const fetchMock = stubApi({ 'PATCH /api/admin/users/2': () => Response.json(ADMIN_USER) });

    await updateUser(2, { display_name: '山田 太郎' });

    const [[, init]] = callsTo(fetchMock, 'PATCH /api/admin/users/2');
    expect(JSON.parse(String(init?.body))).toEqual({ display_name: '山田 太郎' });
  });

  it('401 は、期限切れとして扱う', async () => {
    stubApi({ 'GET /api/admin/users': () => unauthorized() });
    const handler = vi.fn();
    onSessionExpired(handler);

    await expect(fetchUsers()).rejects.toMatchObject({ status: 401 });

    expect(handler).toHaveBeenCalledTimes(1);
  });
});
