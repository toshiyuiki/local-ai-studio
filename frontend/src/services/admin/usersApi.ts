import { apiFetch } from '../../api/client';
import type {
  AdminUser,
  AdminUserCreateRequest,
  AdminUserDetail,
  AdminUserUpdateRequest,
} from './types';

// ユーザーの管理の API（20_api_auth_user_project.md の「4.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** ユーザーの一覧（無効なユーザーも含む。ID の順） */
export function fetchUsers(): Promise<AdminUser[]> {
  return apiFetch<AdminUser[]>('/admin/users');
}

/** ユーザーを作成する（ログイン ID が使われていれば 409 の ApiError） */
export function createUser(body: AdminUserCreateRequest): Promise<AdminUser> {
  return apiFetch<AdminUser>('/admin/users', { method: 'POST', body: JSON.stringify(body) });
}

/** ユーザーの情報と、参加しているプロジェクト（存在しなければ 404 の ApiError） */
export function fetchUser(userId: number): Promise<AdminUserDetail> {
  return apiFetch<AdminUserDetail>(`/admin/users/${userId}`);
}

/** ユーザーを変更する（送った項目だけを変える。規則に反するときは 400 の ApiError） */
export function updateUser(userId: number, body: AdminUserUpdateRequest): Promise<AdminUser> {
  return apiFetch<AdminUser>(`/admin/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}
