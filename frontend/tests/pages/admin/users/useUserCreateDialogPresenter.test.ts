import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useUserCreateDialogPresenter } from '../../../../src/pages/admin/users/useUserCreateDialogPresenter';
import { createUser } from '../../../../src/services/admin/usersApi';
import { ADMIN_USER } from '../../../helpers/adminFixtures';
import { createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/usersApi', () => ({ createUser: vi.fn() }));

function renderPresenter() {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  const { result } = renderHook(() => useUserCreateDialogPresenter({ onClose, onCreated }), {
    wrapper: createWrapper(),
  });
  return { result, onClose, onCreated };
}

type Result = ReturnType<typeof renderPresenter>['result'];

function fillIn(result: Result) {
  act(() => result.current.viewProps.onLoginIdChange('yamada'));
  act(() => result.current.viewProps.onDisplayNameChange('山田'));
  act(() => result.current.viewProps.onPasswordChange('password123'));
}

describe('useUserCreateDialogPresenter', () => {
  beforeEach(() => {
    vi.mocked(createUser).mockReset();
  });

  it('入力に問題があるときは、送信せずに入力欄ごとのエラーを渡す。入力を変えると、そのエラーを消す', () => {
    const { result } = renderPresenter();
    act(() => result.current.viewProps.onLoginIdChange('Ab'));

    act(() => result.current.viewProps.onSubmit());

    expect(result.current.viewProps.fieldErrors).toEqual({
      loginId: 'ログイン ID は英小文字・数字・「.」「_」「-」で3〜32文字にしてください',
      displayName: '表示名を入力してください',
      password: 'パスワードを入力してください',
    });
    expect(createUser).not.toHaveBeenCalled();

    act(() => result.current.viewProps.onLoginIdChange('abc'));
    expect(result.current.viewProps.fieldErrors.loginId).toBeUndefined();
    expect(result.current.viewProps.fieldErrors.displayName).toBe('表示名を入力してください');
  });

  it('送信すると、入力とロール（既定は一般）で作成し、成功したら onCreated を呼ぶ', async () => {
    vi.mocked(createUser).mockResolvedValue(ADMIN_USER);
    const { result, onCreated } = renderPresenter();
    fillIn(result);
    expect(result.current.viewProps.role).toBe('user');

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(ADMIN_USER));
    expect(vi.mocked(createUser).mock.calls[0][0]).toEqual({
      login_id: 'yamada',
      display_name: '山田',
      password: 'password123',
      role: 'user',
    });
  });

  it('ロールを「管理者」にして送れる', async () => {
    vi.mocked(createUser).mockResolvedValue(ADMIN_USER);
    const { result, onCreated } = renderPresenter();
    fillIn(result);
    act(() => result.current.viewProps.onRoleChange('admin'));

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(vi.mocked(createUser).mock.calls[0][0]).toMatchObject({ role: 'admin' });
  });

  it('409 のときは、API のメッセージを渡し、ダイアログは閉じない', async () => {
    vi.mocked(createUser).mockRejectedValue(
      new ApiError(409, 'x', { detail: 'このログイン ID はすでに使われています' }),
    );
    const { result, onCreated, onClose } = renderPresenter();
    fillIn(result);

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() =>
      expect(result.current.viewProps.errorMessage).toBe('このログイン ID はすでに使われています'),
    );
    expect(result.current.viewProps.submitting).toBe(false);
    expect(onCreated).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('送信中は submitting が true で、キャンセルしても閉じない', async () => {
    let resolve: (user: typeof ADMIN_USER) => void = () => {};
    vi.mocked(createUser).mockImplementation(() => new Promise((r) => (resolve = r)));
    const { result, onClose } = renderPresenter();
    fillIn(result);

    act(() => result.current.viewProps.onSubmit());
    await waitFor(() => expect(result.current.viewProps.submitting).toBe(true));

    act(() => result.current.viewProps.onCancel());
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => resolve(ADMIN_USER));
  });

  it('キャンセルで onClose を呼ぶ', () => {
    const { result, onClose } = renderPresenter();
    act(() => result.current.viewProps.onCancel());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
