import AuditLogListView from './AuditLogListView';
import { useAuditLogListPresenter } from './useAuditLogListPresenter';

// 操作ログ（/admin/audit-logs）
export default function AuditLogListPage() {
  const { viewProps } = useAuditLogListPresenter();
  return <AuditLogListView {...viewProps} />;
}
