import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useAuth, useAuthenticatedUser } from '../../../../src/contexts/AuthContext';
import { useUserDetailPresenter } from '../../../../src/pages/admin/users/useUserDetailPresenter';
import { fetchUser, updateUser } from '../../../../src/services/admin/usersApi';
import { ADMIN_USER, ADMIN_USER_DETAIL, SELF_ADMIN_USER } from '../../../helpers/adminFixtures';
import { ADMIN_ME } from '../../../helpers/mockApi';
import { authValue } from '../../../helpers/mockAuth';
import { createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/usersApi', () => ({
  fetchUser: vi.fn(),
  updateUser: vi.fn(),
}));
vi.mock('../../../../src/contexts/AuthContext', () => ({
  useAuth: vi.fn(),
  useAuthenticatedUser: vi.fn(),
}));

const auth = authValue({ status: 'authenticated', ...ADMIN_ME });

/** /admin/users/:userId の画面として Presenter を動かし、読み込みが終わるまで待つ */
async function renderLoaded(userId = 2) {
  const { result } = renderHook(() => useUserDetailPresenter(), {
    wrapper: createWrapper({ pattern: '/admin/users/:userId', path: `/admin/users/${userId}` }),
  });
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

type Result = Awaited<ReturnType<typeof renderLoaded>>;

function basic(result: Result) {
  const value = result.current.viewProps.basic;
  if (!value) throw new Error('基本の情報がありません');
  return value;
}

function password(result: Result) {
  const value = result.current.viewProps.password;
  if (!value) throw new Error('パスワードの再設定がありません');
  return value;
}

describe('useUserDetailPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue(auth);
    vi.mocked(useAuthenticatedUser).mockReturnValue(ADMIN_ME);
    vi.mocked(fetchUser).mockResolvedValue(ADMIN_USER_DETAIL);
  });

  it('ユーザーの情報と、参加しているプロジェクトを渡す', async () => {
    const result = await renderLoaded();

    expect(fetchUser).toHaveBeenCalledWith(2);
    expect(basic(result)).toMatchObject({
      loginId: 'yamada',
      displayName: '山田',
      role: 'user',
      isActive: true,
      canChangeRoleAndStatus: true,
      // 何も変えていなければ保存できない
      canSave: false,
    });
    expect(result.current.viewProps.isSelf).toBe(false);
    expect(result.current.viewProps.projects).toEqual([
      expect.objectContaining({ id: 1, status: '利用中', detailPath: '/admin/projects/1' }),
      expect.objectContaining({ id: 3, name: '古いプロジェクト', status: 'アーカイブ済み' }),
    ]);
  });

  it('存在しないユーザー（404）は notFound', async () => {
    vi.mocked(fetchUser).mockRejectedValue(new ApiError(404, 'x'));
    const { result } = renderHook(() => useUserDetailPresenter(), {
      wrapper: createWrapper({ pattern: '/admin/users/:userId', path: '/admin/users/9' }),
    });

    await waitFor(() => expect(result.current.viewProps.status).toEqual({ kind: 'notFound' }));
  });

  it('変えた項目だけを PATCH で送り、成功したら「保存しました」を出す', async () => {
    vi.mocked(updateUser).mockResolvedValue({ ...ADMIN_USER, display_name: '山田 太郎' });
    const result = await renderLoaded();
    // 変更のあとに取り直すと、サーバーは変更後の値を返す
    vi.mocked(fetchUser).mockResolvedValue({ ...ADMIN_USER_DETAIL, display_name: '山田 太郎' });

    act(() => basic(result).onDisplayNameChange('山田 太郎'));
    expect(basic(result).canSave).toBe(true);
    act(() => basic(result).onSave());

    await waitFor(() =>
      expect(basic(result).message).toEqual({ kind: 'success', text: '保存しました' }),
    );
    expect(updateUser).toHaveBeenCalledWith(2, { display_name: '山田 太郎' });
    expect(basic(result).displayName).toBe('山田 太郎');
  });

  it('表示名が空のときは、送らずに入力欄のエラーを渡す', async () => {
    const result = await renderLoaded();

    act(() => basic(result).onDisplayNameChange(''));
    act(() => basic(result).onSave());

    expect(basic(result).displayNameError).toBe('表示名を入力してください');
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('無効にするときは確認を出し、確認してから送る', async () => {
    vi.mocked(updateUser).mockResolvedValue({ ...ADMIN_USER, is_active: false });
    const result = await renderLoaded();

    act(() => basic(result).onActiveChange(false));
    act(() => basic(result).onSave());

    expect(updateUser).not.toHaveBeenCalled();
    const confirm = result.current.viewProps.confirm;
    expect(confirm?.message).toBe(
      '山田さんを無効にします。ログイン中であればすぐにログアウトされます',
    );

    act(() => confirm?.onConfirm());

    await waitFor(() => expect(result.current.viewProps.confirm).toBeNull());
    expect(updateUser).toHaveBeenCalledWith(2, { is_active: false });
  });

  it('無効にする確認をキャンセルすると、送らない', async () => {
    const result = await renderLoaded();

    act(() => basic(result).onActiveChange(false));
    act(() => basic(result).onSave());
    act(() => result.current.viewProps.confirm?.onCancel());

    expect(result.current.viewProps.confirm).toBeNull();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('サーバーのエラー（400）は、API のメッセージを出す', async () => {
    vi.mocked(updateUser).mockRejectedValue(
      new ApiError(400, 'x', { detail: '有効な管理者がいなくなるため変更できません' }),
    );
    const result = await renderLoaded();

    act(() => basic(result).onRoleChange('admin'));
    act(() => basic(result).onSave());

    await waitFor(() =>
      expect(basic(result).message).toEqual({
        kind: 'error',
        text: '有効な管理者がいなくなるため変更できません',
      }),
    );
  });

  it('パスワードの再設定：文字数を確かめ、確認してから password だけを送る', async () => {
    vi.mocked(updateUser).mockResolvedValue(ADMIN_USER);
    const result = await renderLoaded();

    act(() => password(result).onPasswordChange('short'));
    act(() => password(result).onSubmit());
    expect(password(result).error).toBe('パスワードは8〜128文字にしてください');
    expect(result.current.viewProps.confirm).toBeNull();

    act(() => password(result).onPasswordChange('new-password'));
    act(() => password(result).onSubmit());
    expect(result.current.viewProps.confirm?.message).toContain(
      'ログイン中であればすぐにログアウトされます',
    );
    act(() => result.current.viewProps.confirm?.onConfirm());

    await waitFor(() =>
      expect(password(result).message).toEqual({
        kind: 'success',
        text: 'パスワードを再設定しました',
      }),
    );
    expect(updateUser).toHaveBeenCalledWith(2, { password: 'new-password' });
    expect(password(result).password).toBe('');
  });

  it('自分自身のときは、ロールと状態を変えられず、パスワードの再設定を出さない', async () => {
    vi.mocked(fetchUser).mockResolvedValue({ ...SELF_ADMIN_USER, projects: [] });
    const result = await renderLoaded(1);

    expect(result.current.viewProps.isSelf).toBe(true);
    expect(basic(result).canChangeRoleAndStatus).toBe(false);
    expect(result.current.viewProps.password).toBeNull();
  });

  it('自分の表示名を変えたら、自分の情報を取り直す（ヘッダーの表示のため）', async () => {
    vi.mocked(fetchUser).mockResolvedValue({ ...SELF_ADMIN_USER, projects: [] });
    vi.mocked(updateUser).mockResolvedValue({ ...SELF_ADMIN_USER, display_name: '新しい名前' });
    const result = await renderLoaded(1);

    act(() => basic(result).onDisplayNameChange('新しい名前'));
    act(() => basic(result).onSave());

    await waitFor(() => expect(auth.refreshMe).toHaveBeenCalled());
  });
});
