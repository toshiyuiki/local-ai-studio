import Message from '../../../components/ui/Message';
import type { HealthDisplay } from './healthStatus';

export type SystemStatusViewProps = {
  /** システムの状態の表示内容 */
  health: HealthDisplay;
};

// 管理画面のトップの表示：システムの状態（backend と DB）
export default function SystemStatusView({ health }: SystemStatusViewProps) {
  return (
    <section>
      <h1>システムの状態</h1>
      {health.loading ? (
        <p>確認中…</p>
      ) : (
        <>
          <dl className="health-status">
            <dt>backend</dt>
            <dd data-testid="health-backend">{health.backend}</dd>
            <dt>DB</dt>
            <dd data-testid="health-db">{health.db}</dd>
          </dl>
          {health.errorMessage && <Message kind="error">{health.errorMessage}</Message>}
        </>
      )}
    </section>
  );
}
