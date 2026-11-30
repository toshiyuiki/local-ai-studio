import { apiFetch } from '../../api/client';
import type {
  AdminProject,
  AdminProjectCreateRequest,
  AdminProjectUpdateRequest,
  ProjectMember,
  ProjectMemberAddRequest,
} from './types';

// プロジェクトの管理の API（20_api_auth_user_project.md の「5.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** プロジェクトの一覧（アーカイブしたものも含む。ID の順） */
export function fetchAdminProjects(): Promise<AdminProject[]> {
  return apiFetch<AdminProject[]>('/admin/projects');
}

/** プロジェクトを作成する（名称が使われていれば 409 の ApiError） */
export function createProject(body: AdminProjectCreateRequest): Promise<AdminProject> {
  return apiFetch<AdminProject>('/admin/projects', { method: 'POST', body: JSON.stringify(body) });
}

/** プロジェクトの情報（存在しなければ 404 の ApiError） */
export function fetchAdminProject(projectId: number): Promise<AdminProject> {
  return apiFetch<AdminProject>(`/admin/projects/${projectId}`);
}

/** プロジェクトを変更する（送った項目だけを変える。アーカイブ・解除もこれで行う） */
export function updateProject(
  projectId: number,
  body: AdminProjectUpdateRequest,
): Promise<AdminProject> {
  return apiFetch<AdminProject>(`/admin/projects/${projectId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

/** メンバーの一覧（追加した順） */
export function fetchMembers(projectId: number): Promise<ProjectMember[]> {
  return apiFetch<ProjectMember[]>(`/admin/projects/${projectId}/members`);
}

/** メンバーを追加する（すでにメンバーなら 409、ユーザーがいなければ 404 の ApiError） */
export function addMember(projectId: number, userId: number): Promise<ProjectMember> {
  const body: ProjectMemberAddRequest = { user_id: userId };
  return apiFetch<ProjectMember>(`/admin/projects/${projectId}/members`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** メンバーから外す（204） */
export async function removeMember(projectId: number, userId: number): Promise<void> {
  await apiFetch<void>(`/admin/projects/${projectId}/members/${userId}`, { method: 'DELETE' });
}
