import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../../../src/contexts/AuthContext';
import { useRefreshAfterProjectChange } from '../../../../src/pages/admin/projects/useRefreshAfterProjectChange';
import { adminQueryKeys } from '../../../../src/services/admin/queryKeys';
import { projectQueryKeys } from '../../../../src/services/projects/queryKeys';
import { ADMIN_ME } from '../../../helpers/mockApi';
import { authValue } from '../../../helpers/mockAuth';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/contexts/AuthContext', () => ({ useAuth: vi.fn() }));

const auth = authValue({ status: 'authenticated', ...ADMIN_ME });

describe('useRefreshAfterProjectChange', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue(auth);
  });

  it('ユーザー・自分の情報・プロジェクトの画面・プロジェクトの管理のデータを最新にする', async () => {
    const client = createTestQueryClient();
    // キャッシュを用意し、消える・取り直しの対象になることを確かめる
    client.setQueryData(adminQueryKeys.users, []);
    client.setQueryData(adminQueryKeys.projects, []);
    client.setQueryData(adminQueryKeys.members(1), []);
    client.setQueryData(projectQueryKeys.detail(1), { id: 1 });
    client.setQueryData(['other'], 'そのまま');
    const { result } = renderHook(() => useRefreshAfterProjectChange(), {
      wrapper: createWrapper({}, client),
    });

    await result.current();

    expect(auth.refreshMe).toHaveBeenCalledTimes(1);
    // プロジェクトの画面のキャッシュは消す
    expect(client.getQueryData(projectQueryKeys.detail(1))).toBeUndefined();
    // ユーザー・プロジェクトの管理のデータは取り直しの対象にする
    expect(client.getQueryState(adminQueryKeys.users)?.isInvalidated).toBe(true);
    expect(client.getQueryState(adminQueryKeys.projects)?.isInvalidated).toBe(true);
    expect(client.getQueryState(adminQueryKeys.members(1))?.isInvalidated).toBe(true);
    // 関係のないデータは変えない
    expect(client.getQueryData(['other'])).toBe('そのまま');
    expect(client.getQueryState(['other'])?.isInvalidated).toBe(false);
  });
});
