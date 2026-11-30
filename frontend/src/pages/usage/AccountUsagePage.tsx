import UsageView from './UsageView';
import { useUsagePresenter } from './useUsagePresenter';

// 自分の利用状況（/account/usage。ログインしたユーザー）
export default function AccountUsagePage() {
  const { viewProps } = useUsagePresenter('account');
  return <UsageView {...viewProps} />;
}
