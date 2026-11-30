import SystemStatusView from './SystemStatusView';
import { useSystemStatusPresenter } from './useSystemStatusPresenter';

// 管理画面のトップ：システムの状態（/admin）
export default function SystemStatusPage() {
  const { viewProps } = useSystemStatusPresenter();
  return <SystemStatusView {...viewProps} />;
}
