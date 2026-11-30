import { ApiError } from '../../api/client';

// 管理画面のエラーの文言（11_screen_user_project.md の「4.」）

/** 403（自分が管理者でなくなった、など）のときの文言 */
export const FORBIDDEN_MESSAGE = 'この操作をする権限がありません';

/**
 * 作成・変更に失敗したときの文言。
 * サーバーが返したメッセージ（409・400 などの detail）があればそれを使う
 * @param action 「保存」「追加」など（「〜できませんでした」の前の部分）
 */
export function toMutationErrorMessage(error: unknown, action: string): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return FORBIDDEN_MESSAGE;
    if (error.detail) return error.detail;
    return `${action}できませんでした（${error.status}）`;
  }
  return `${action}できませんでした（サーバーに接続できませんでした）`;
}

/**
 * 一覧・詳細の取得に失敗したときの文言
 * @param target 「ユーザーの一覧」など（「〜を読み込めませんでした」の前の部分）
 */
export function toLoadErrorMessage(error: unknown, target: string): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return FORBIDDEN_MESSAGE;
    return `${target}を読み込めませんでした（${error.status}）`;
  }
  return `${target}を読み込めませんでした（サーバーに接続できませんでした）`;
}

/** Ollama に接続できないとき（503）の文言 */
export const OLLAMA_UNAVAILABLE_MESSAGE = 'Ollama に接続できません';

/** ComfyUI に接続できないとき（503）の文言 */
export const COMFYUI_UNAVAILABLE_MESSAGE = 'ComfyUI に接続できません';

/** Ollama・ComfyUI に接続できないエラー（503）か */
export function isServiceUnavailableError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 503;
}
