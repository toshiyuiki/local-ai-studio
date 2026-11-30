import { apiFetch } from '../../api/client';
import type { PeriodRange } from '../period/period';
import type { UsageReport } from './types';

// 利用量の API（24_api_usage_audit.md の「2.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** 管理者の利用量の絞り込み（期間は必須。プロジェクト・ユーザーは省略したらすべて） */
export type AdminUsageFilters = PeriodRange & {
  projectId?: number;
  userId?: number;
};

/** 期間（from を含み、to を含まない）を問い合わせの項目にする */
function periodParams(range: PeriodRange): URLSearchParams {
  const params = new URLSearchParams();
  params.set('from', range.from);
  params.set('to', range.to);
  return params;
}

/** すべてのユーザー・プロジェクトの利用量（管理者） */
export function fetchAdminUsage(filters: AdminUsageFilters): Promise<UsageReport> {
  const params = periodParams(filters);
  if (filters.projectId !== undefined) params.set('project_id', String(filters.projectId));
  if (filters.userId !== undefined) params.set('user_id', String(filters.userId));
  return apiFetch<UsageReport>(`/admin/usage?${params.toString()}`);
}

/** 自分の利用量（プロジェクトごと） */
export function fetchMyUsage(range: PeriodRange): Promise<UsageReport> {
  return apiFetch<UsageReport>(`/auth/me/usage?${periodParams(range).toString()}`);
}
