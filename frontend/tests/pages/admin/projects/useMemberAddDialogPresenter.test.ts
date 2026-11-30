import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useAuth } from '../../../../src/contexts/AuthContext';
import { useMemberAddDialogPresenter } from '../../../../src/pages/admin/projects/useMemberAddDialogPresenter';
import { addMember } from '../../../../src/services/admin/projectsApi';
import { fetchUsers } from '../../../../src/services/admin/usersApi';
import { ADMIN_USER, MEMBER, SELF_ADMIN_USER } from '../../../helpers/adminFixtures';
import { ADMIN_ME } from '../../../helpers/mockApi';
import { authValue } from '../../../helpers/mockAuth';
import type { QueryClient } from '@tanstack/react-query';
import { projectQueryKeys } from '../../../../src/services/projects/queryKeys';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/projectsApi', () => ({ addMember: vi.fn() }));
vi.mock('../../../../src/services/admin/usersApi', () => ({ fetchUsers: vi.fn() }));
vi.mock('../../../../src/contexts/AuthContext', () => ({ useAuth: vi.fn() }));

const auth = authValue({ status: 'authenticated', ...ADMIN_ME });
const INACTIVE_USER = {
  ...ADMIN_USER,
  id: 4,
  login_id: 'sato',
  display_name: '佐藤',
  is_active: false,
};

async function renderLoaded(
  memberUserIds: number[] = [2],
  client: QueryClient = createTestQueryClient(),
) {
  const onClose = vi.fn();
  const onAdded = vi.fn();
  const { result } = renderHook(
    () => useMemberAddDialogPresenter({ projectId: 1, memberUserIds, onClose, onAdded }),
    { wrapper: createWrapper({}, client) },
  );
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return { result, onClose, onAdded };
}

describe('useMemberAddDialogPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue(auth);
    vi.mocked(fetchUsers).mockResolvedValue([SELF_ADMIN_USER, ADMIN_USER, INACTIVE_USER]);
  });

  it('まだメンバーでないユーザー（無効なユーザーも含む）を選択肢に出す', async () => {
    const { result } = await renderLoaded([2]);

    expect(result.current.viewProps.options).toEqual([
      { value: '1', label: '管理者さん（admin）' },
      { value: '4', label: '佐藤（sato）・無効' },
    ]);
  });

  it('選ぶまで「追加する」を押せない', async () => {
    const { result } = await renderLoaded();

    expect(result.current.viewProps.canSubmit).toBe(false);
    act(() => result.current.viewProps.onSelect('4'));
    expect(result.current.viewProps.canSubmit).toBe(true);
  });

  it('追加すると、自分の情報を取り直し、onAdded を呼ぶ', async () => {
    const added = { ...MEMBER, user_id: 4 };
    vi.mocked(addMember).mockResolvedValue(added);
    const { result, onAdded } = await renderLoaded();

    act(() => result.current.viewProps.onSelect('4'));
    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(added));
    expect(addMember).toHaveBeenCalledWith(1, 4);
    expect(auth.refreshMe).toHaveBeenCalled();
  });

  it('追加したら、プロジェクトの画面のキャッシュ（GET /api/projects/{id}）を消す', async () => {
    vi.mocked(addMember).mockResolvedValue({ ...MEMBER, user_id: 4 });
    const client = createTestQueryClient();
    client.setQueryData(projectQueryKeys.detail(1), { id: 1 });
    const { result, onAdded } = await renderLoaded([2], client);

    act(() => result.current.viewProps.onSelect('4'));
    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    expect(client.getQueryData(projectQueryKeys.detail(1))).toBeUndefined();
  });

  it('409 のときは、API のメッセージを渡す', async () => {
    vi.mocked(addMember).mockRejectedValue(
      new ApiError(409, 'x', { detail: 'すでにメンバーです' }),
    );
    const { result, onAdded } = await renderLoaded();

    act(() => result.current.viewProps.onSelect('1'));
    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(result.current.viewProps.errorMessage).toBe('すでにメンバーです'));
    expect(onAdded).not.toHaveBeenCalled();
  });
});
