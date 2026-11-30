import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { shouldClearPassword, toLoginErrorMessage } from '../../../src/pages/login/loginMessages';

describe('loginMessages', () => {
  it('401 のときは、API のメッセージを使う', () => {
    const error = new ApiError(401, 'x', {
      detail: 'ログイン ID またはパスワードが違います（API）',
    });
    expect(toLoginErrorMessage(error)).toBe('ログイン ID またはパスワードが違います（API）');
  });

  it('401 で API のメッセージがないときは、決まった文言にする', () => {
    expect(toLoginErrorMessage(new ApiError(401, 'x'))).toBe(
      'ログイン ID またはパスワードが違います',
    );
  });

  it.each([422, 500])('%d のときは、エラー番号を表示する', (status) => {
    expect(toLoginErrorMessage(new ApiError(status, 'x', { detail: 'API の文言' }))).toBe(
      `ログインできませんでした（${status}）`,
    );
  });

  it('サーバーに接続できないときは、その旨を表示する', () => {
    expect(toLoginErrorMessage(new TypeError('Failed to fetch'))).toBe(
      'ログインできませんでした（サーバーに接続できませんでした）',
    );
  });

  it.each([
    [new ApiError(401, 'x'), true],
    [new ApiError(500, 'x'), false],
    [new TypeError('Failed to fetch'), false],
  ])('shouldClearPassword(%o) は %s', (error, expected) => {
    expect(shouldClearPassword(error)).toBe(expected);
  });
});
