import { ApiError, apiFetch, setUnauthorizedHandler } from '../../api/client';
import type { LoginRequest, MeResponse, PasswordChangeRequest } from './types';

// 認証 API（20_api_auth_user_project.md の「2. 認証」）の呼び出し関数

// 自分の情報・ログイン・ログアウトは、401 を「期限切れ」として扱わない（ログイン状態の管理や画面の中で扱う）。
// パスワードの変更は、今のパスワードの誤りが 400 のため、401 はほかの API と同じく期限切れとして扱う
const NO_UNAUTHORIZED_HANDLER = { handleUnauthorized: false } as const;

/** 自分の情報を取得する（ログインしていなければ 401 の ApiError） */
export function fetchMe(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/auth/me', undefined, NO_UNAUTHORIZED_HANDLER);
}

/** ログインする（失敗は 401 の ApiError） */
export function login(loginId: string, password: string): Promise<MeResponse> {
  const body: LoginRequest = { login_id: loginId, password };
  return apiFetch<MeResponse>(
    '/auth/login',
    { method: 'POST', body: JSON.stringify(body) },
    NO_UNAUTHORIZED_HANDLER,
  );
}

/** ログアウトする（204） */
export async function logout(): Promise<void> {
  await apiFetch<void>('/auth/logout', { method: 'POST' }, NO_UNAUTHORIZED_HANDLER);
}

/**
 * 自分のパスワードを変更する（204。今のパスワードが違うときは 400 の ApiError）。
 * 401 は期限切れとして扱う（ログイン画面へ移る）
 */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const body: PasswordChangeRequest = {
    current_password: currentPassword,
    new_password: newPassword,
  };
  await apiFetch<void>('/auth/password', { method: 'PUT', body: JSON.stringify(body) });
}

/** ログインしていない（401）エラーかどうか */
export function isUnauthorizedError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

/**
 * ログイン中にほかの API が 401 を返したとき（セッションの期限切れなど）に呼ぶ処理を登録する。
 * @returns 登録を外す関数
 */
export function onSessionExpired(handler: () => void): () => void {
  return setUnauthorizedHandler(handler);
}
