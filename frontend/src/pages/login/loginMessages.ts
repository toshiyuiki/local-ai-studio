import { ApiError } from '../../api/client';

// ログイン画面だけで使う Model（表示する文言）

/** ログイン中に API が 401 を返して、ログイン画面へ移ったときのお知らせ */
export const SESSION_EXPIRED_MESSAGE =
  'ログインの有効期限が切れました。もう一度ログインしてください';

/** ログインに失敗したときに表示するメッセージ */
export function toLoginErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return error.detail ?? 'ログイン ID またはパスワードが違います';
    }
    return `ログインできませんでした（${error.status}）`;
  }
  return 'ログインできませんでした（サーバーに接続できませんでした）';
}

/** ログインに失敗したときに、パスワードの入力欄を空にするか（ID・パスワードの誤り（401）のときだけ） */
export function shouldClearPassword(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}
