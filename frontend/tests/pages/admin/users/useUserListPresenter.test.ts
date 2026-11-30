import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useUserListPresenter } from '../../../../src/pages/admin/users/useUserListPresenter';
import { fetchUsers } from '../../../../src/services/admin/usersApi';
import { ADMIN_USER, SELF_ADMIN_USER } from '../../../helpers/adminFixtures';
import { createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/usersApi', () => ({ fetchUsers: vi.fn() }));

function renderPresenter() {
  return renderHook(() => useUserListPresenter(), { wrapper: createWrapper() }).result;
}

describe('useUserListPresenter', () => {
  beforeEach(() => {
    vi.mocked(fetchUsers).mockReset();
  });

  it('取得したユーザーを、表示の形にして渡す（無効なユーザーも含む）', async () => {
    vi.mocked(fetchUsers).mockResolvedValue([SELF_ADMIN_USER, { ...ADMIN_USER, is_active: false }]);

    const result = renderPresenter();

    expect(result.current.viewProps.status).toEqual({ kind: 'loading' });
    await waitFor(() => expect(result.current.viewProps.status).toBeNull());
    expect(result.current.viewProps.rows).toEqual([
      expect.objectContaining({
        id: 1,
        loginId: 'admin',
        role: '管理者',
        status: '有効',
        detailPath: '/admin/users/1',
      }),
      expect.objectContaining({
        id: 2,
        loginId: 'yamada',
        displayName: '山田',
        role: '一般',
        status: '無効',
        detailPath: '/admin/users/2',
      }),
    ]);
    expect(result.current.viewProps.rows[1].createdAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  it('取得に失敗したら、エラーの文言を渡す', async () => {
    vi.mocked(fetchUsers).mockRejectedValue(new ApiError(403, 'x'));

    const result = renderPresenter();

    await waitFor(() =>
      expect(result.current.viewProps.status).toEqual({
        kind: 'error',
        message: 'この操作をする権限がありません',
      }),
    );
  });

  it('「ユーザーを追加」でダイアログを開き、追加できたら閉じてメッセージを出す', async () => {
    vi.mocked(fetchUsers).mockResolvedValue([]);
    const result = renderPresenter();

    act(() => result.current.viewProps.onAdd());
    expect(result.current.createDialogOpen).toBe(true);

    act(() => result.current.closeCreateDialog());
    expect(result.current.createDialogOpen).toBe(false);

    act(() => result.current.viewProps.onAdd());
    act(() => result.current.handleCreated(ADMIN_USER));
    expect(result.current.createDialogOpen).toBe(false);
    expect(result.current.viewProps.message).toBe('ユーザー「yamada」を追加しました');
  });
});
