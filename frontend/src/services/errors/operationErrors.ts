import { ApiError } from '../../api/client';

// 利用者の画面の操作（取り消し・名前の変更・削除など）のエラーの文言（14_screen_image.md の「3.」、18_screen_model3d.md の「7.」）。
// 画像生成と 3D モデルの画面で共通に使う（refactor/9）

/**
 * 操作に失敗したときの文言（API のメッセージがあればそれを使う。期限切れは null）
 * @param action 「取り消し」「保存」「削除」など（「〜できませんでした」の前の部分）
 */
export function toOperationErrorMessage(error: unknown, action: string): string | null {
  if (error instanceof ApiError) {
    // 期限切れはログイン画面へ移るので、文言は出さない
    if (error.status === 401) return null;
    return error.detail ?? `${action}できませんでした（${error.status}）`;
  }
  return `${action}できませんでした（サーバーに接続できませんでした）`;
}
