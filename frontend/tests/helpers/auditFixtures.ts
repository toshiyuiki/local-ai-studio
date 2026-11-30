import type { AuditLog } from '../../src/services/admin/types';

// 操作ログのテストで使うデータ（24_api_usage_audit.md の「3.」の JSON の例の形）

/** 操作ログの1行（プロジェクトの変更） */
export const AUDIT_LOG: AuditLog = {
  id: 120,
  created_at: '2026-11-21T10:00:00Z',
  user_id: 1,
  login_id: 'admin',
  display_name: '管理者',
  action: 'admin.project.update',
  project_id: 1,
  project_name: 'サンプルプロジェクト',
  target_type: 'project',
  target_id: 1,
  detail: { features: { image: true } },
};

/** 操作ログの1行を、一部を変えて作る */
export function auditLog(patch: Partial<AuditLog>): AuditLog {
  return { ...AUDIT_LOG, ...patch };
}

/** ID が startId から1ずつ減る、count 行の操作ログ（新しい順） */
export function auditLogs(startId: number, count: number): AuditLog[] {
  return Array.from({ length: count }, (_, index) => auditLog({ id: startId - index }));
}
