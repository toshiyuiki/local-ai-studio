import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  PASSWORD_CHANGED_MESSAGE,
  toPasswordChangeErrorMessage,
} from '../../../src/pages/password-change/passwordChangeMessages';

describe('toPasswordChangeErrorMessage', () => {
  it('今のパスワードが違う（400）ときは、API のメッセージを使う', () => {
    const error = new ApiError(400, 'x', { detail: '今のパスワードが違います' });
    expect(toPasswordChangeErrorMessage(error)).toBe('今のパスワードが違います');
  });

  it('400 以外のエラーのときは、API のメッセージではなく、エラー番号を表示する', () => {
    const error = new ApiError(500, 'x', { detail: 'サーバーのエラー' });
    expect(toPasswordChangeErrorMessage(error)).toBe('パスワードを変更できませんでした（500）');
  });

  it('400 で API のメッセージがないときは、エラー番号を表示する', () => {
    expect(toPasswordChangeErrorMessage(new ApiError(400, 'x'))).toBe(
      'パスワードを変更できませんでした（400）',
    );
  });

  it('成功のメッセージは、ほかのブラウザでのログインが切れたことも伝える（10_screen_auth.md）', () => {
    expect(PASSWORD_CHANGED_MESSAGE).toContain('パスワードを変更しました');
    expect(PASSWORD_CHANGED_MESSAGE).toContain('ほかのブラウザでのログインは切れました');
  });

  it('backend に接続できないときは、その旨を表示する', () => {
    expect(toPasswordChangeErrorMessage(new TypeError('Failed to fetch'))).toBe(
      'パスワードを変更できませんでした（サーバーに接続できませんでした）',
    );
  });
});
