import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthenticatedUser } from '../../../src/contexts/AuthContext';
import { useProjectSelectPresenter } from '../../../src/pages/project-select/useProjectSelectPresenter';
import { saveLastProjectId } from '../../../src/services/projects/lastProject';
import { ADMIN_ME, MEMBER_ME, USER_ME } from '../../helpers/mockApi';

vi.mock('../../../src/contexts/AuthContext', () => ({ useAuthenticatedUser: vi.fn() }));

describe('useProjectSelectPresenter', () => {
  beforeEach(() => {
    vi.mocked(useAuthenticatedUser).mockReturnValue(MEMBER_ME);
  });

  it('最後に使ったプロジェクトに参加していれば、そこへ移る', () => {
    saveLastProjectId(2);

    const { result } = renderHook(() => useProjectSelectPresenter());

    expect(result.current.redirectTo).toBe('/projects/2');
  });

  it('最後に使ったプロジェクトに参加していなければ、先頭（名前の順）へ移る', () => {
    saveLastProjectId(9);

    const { result } = renderHook(() => useProjectSelectPresenter());

    expect(result.current.redirectTo).toBe('/projects/1');
  });

  it('参加しているプロジェクトがなければ、移らない。管理者かどうかを渡す', () => {
    vi.mocked(useAuthenticatedUser).mockReturnValue(USER_ME);
    const user = renderHook(() => useProjectSelectPresenter()).result;
    expect(user.current.redirectTo).toBeNull();
    expect(user.current.viewProps.isAdmin).toBe(false);

    vi.mocked(useAuthenticatedUser).mockReturnValue(ADMIN_ME);
    const admin = renderHook(() => useProjectSelectPresenter()).result;
    expect(admin.current.redirectTo).toBeNull();
    expect(admin.current.viewProps.isAdmin).toBe(true);
  });
});
