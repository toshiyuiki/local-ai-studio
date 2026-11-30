import { ApiError } from '../../api/client';

// ProjectLayout だけで使う Model（エラーの文言）

/** 存在しないプロジェクトとして扱うエラーか（参加していない・アーカイブされた・存在しないときは 404） */
export function isProjectNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/** プロジェクトを読み込めなかったときの文言（404 以外） */
export function toProjectLoadErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return `プロジェクトを読み込めませんでした（${error.status}）`;
  }
  return 'プロジェクトを読み込めませんでした（サーバーに接続できませんでした）';
}
