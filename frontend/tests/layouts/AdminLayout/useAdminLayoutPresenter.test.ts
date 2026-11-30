import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAuthenticatedUser } from '../../../src/contexts/AuthContext';
import { useAdminLayoutPresenter } from '../../../src/layouts/AdminLayout/useAdminLayoutPresenter';
import { ADMIN_ME, USER_ME } from '../../helpers/mockApi';

vi.mock('../../../src/contexts/AuthContext', () => ({ useAuthenticatedUser: vi.fn() }));

describe('useAdminLayoutPresenter', () => {
  it.each([
    [ADMIN_ME, true],
    [USER_ME, false],
  ])('ロールで管理者かを決める（%#）', (me, expected) => {
    vi.mocked(useAuthenticatedUser).mockReturnValue(me);

    const { result } = renderHook(() => useAdminLayoutPresenter());

    expect(result.current.viewProps.isAdmin).toBe(expected);
  });
});
