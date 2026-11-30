import { apiFetch } from '../../api/client';
import type { AuditLog } from './types';

// 操作ログの API（24_api_usage_audit.md の「3.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** 1回に読み込む行の数（返った行がこの数のときだけ「さらに読み込む」を出す） */
export const AUDIT_LOG_PAGE_SIZE = 100;

/** 操作ログの絞り込み（省略した項目では絞り込まない） */
export type AuditLogFilters = {
  /** 期間の始まり（ISO 8601。含む） */
  from?: string;
  /** 期間の終わり（ISO 8601。含まない） */
  to?: string;
  userId?: number;
  /** 操作の種類（前方一致。「admin.」など） */
  action?: string;
  projectId?: number;
};

/**
 * 操作ログの一覧（新しい順）
 * @param beforeId この ID より前（小さい ID）の行だけを読む（「さらに読み込む」）
 */
export function fetchAuditLogs(
  filters: AuditLogFilters,
  beforeId?: number,
  limit: number = AUDIT_LOG_PAGE_SIZE,
): Promise<AuditLog[]> {
  const params = new URLSearchParams();
  if (filters.from !== undefined) params.set('from', filters.from);
  if (filters.to !== undefined) params.set('to', filters.to);
  if (filters.userId !== undefined) params.set('user_id', String(filters.userId));
  if (filters.action) params.set('action', filters.action);
  if (filters.projectId !== undefined) params.set('project_id', String(filters.projectId));
  if (beforeId !== undefined) params.set('before_id', String(beforeId));
  params.set('limit', String(limit));
  return apiFetch<AuditLog[]>(`/admin/audit-logs?${params.toString()}`);
}
