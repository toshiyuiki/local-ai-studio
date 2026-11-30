import { apiFetch } from '../../api/client';
import type { ProjectResponse } from './types';

// プロジェクトの利用の API（20_api_auth_user_project.md の「3.」）の呼び出し関数

/** 参加しているプロジェクトの情報を取得する（参加していない・アーカイブされた・存在しないときは 404 の ApiError） */
export function fetchProject(projectId: number): Promise<ProjectResponse> {
  return apiFetch<ProjectResponse>(`/projects/${projectId}`);
}
