import UsageView from './UsageView';
import { useUsagePresenter } from './useUsagePresenter';

// 利用状況（/admin/usage。すべてのユーザー・プロジェクト。管理者）
export default function AdminUsagePage() {
  const { viewProps } = useUsagePresenter('admin');
  return <UsageView {...viewProps} />;
}
