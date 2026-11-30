import { ApiError } from '../../api/client';

// パスワードの変更画面だけで使う Model（表示する文言）

/** 変更に成功したときのメッセージ */
export const PASSWORD_CHANGED_MESSAGE =
  'パスワードを変更しました。ほかのブラウザでのログインは切れました。';

/** 変更に失敗したときに表示するメッセージ */
export function toPasswordChangeErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    // API のメッセージを使うのは、今のパスワードが違うとき（400）だけ
    if (error.status === 400 && error.detail) return error.detail;
    return `パスワードを変更できませんでした（${error.status}）`;
  }
  return 'パスワードを変更できませんでした（サーバーに接続できませんでした）';
}
