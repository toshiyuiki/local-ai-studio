import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { PASSWORD_CHANGED_MESSAGE } from '../../../src/pages/password-change/passwordChangeMessages';
import { usePasswordChangePresenter } from '../../../src/pages/password-change/usePasswordChangePresenter';
import { changePassword } from '../../../src/services/auth/authApi';

vi.mock('../../../src/services/auth/authApi', () => ({ changePassword: vi.fn() }));

type Result = { current: ReturnType<typeof usePasswordChangePresenter> };

/** 3つの入力欄に入力する */
function fillIn(result: Result, current: string, next: string, confirm: string) {
  act(() => result.current.viewProps.onCurrentPasswordChange(current));
  act(() => result.current.viewProps.onNewPasswordChange(next));
  act(() => result.current.viewProps.onConfirmPasswordChange(confirm));
}

describe('usePasswordChangePresenter', () => {
  beforeEach(() => {
    vi.mocked(changePassword).mockReset();
  });

  it('入力に問題があるときは、送信せずにメッセージを表示する', () => {
    const { result } = renderHook(() => usePasswordChangePresenter());
    fillIn(result, 'old-password', 'new-password1', 'new-password2');

    act(() => result.current.viewProps.onSubmit());

    expect(result.current.viewProps.message).toEqual({
      kind: 'error',
      text: '新しいパスワードと確認が一致しません',
    });
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('成功すると、成功のメッセージを表示し、入力欄を空にする', async () => {
    vi.mocked(changePassword).mockResolvedValue(undefined);
    const { result } = renderHook(() => usePasswordChangePresenter());
    fillIn(result, 'old-password', 'new-password', 'new-password');

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({
        kind: 'success',
        text: PASSWORD_CHANGED_MESSAGE,
      }),
    );
    expect(changePassword).toHaveBeenCalledWith('old-password', 'new-password');
    expect(result.current.viewProps.currentPassword).toBe('');
    expect(result.current.viewProps.newPassword).toBe('');
    expect(result.current.viewProps.confirmPassword).toBe('');
    expect(result.current.viewProps.submitting).toBe(false);
  });

  it('失敗すると、エラーのメッセージを表示し、入力は残す', async () => {
    vi.mocked(changePassword).mockRejectedValue(
      new ApiError(400, 'x', { detail: '今のパスワードが違います' }),
    );
    const { result } = renderHook(() => usePasswordChangePresenter());
    fillIn(result, 'wrong-password', 'new-password', 'new-password');

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({
        kind: 'error',
        text: '今のパスワードが違います',
      }),
    );
    expect(result.current.viewProps.currentPassword).toBe('wrong-password');
    expect(result.current.viewProps.submitting).toBe(false);
  });

  it('送信中は submitting が true になり、もう一度送信しても呼ばない', async () => {
    let resolveChange: () => void = () => {};
    vi.mocked(changePassword).mockImplementation(
      () => new Promise<void>((resolve) => (resolveChange = resolve)),
    );
    const { result } = renderHook(() => usePasswordChangePresenter());
    fillIn(result, 'old-password', 'new-password', 'new-password');

    act(() => result.current.viewProps.onSubmit());
    expect(result.current.viewProps.submitting).toBe(true);
    expect(result.current.viewProps.message).toBeNull();

    act(() => result.current.viewProps.onSubmit());
    expect(changePassword).toHaveBeenCalledTimes(1);

    await act(async () => resolveChange());
    expect(result.current.viewProps.submitting).toBe(false);
  });
});
