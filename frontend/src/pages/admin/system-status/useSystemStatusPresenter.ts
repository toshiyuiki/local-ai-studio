import { useEffect, useState } from 'react';
import { fetchHealth } from '../../../services/health/healthApi';
import type { SystemStatusViewProps } from './SystemStatusView';
import { toHealthDisplay, toHealthErrorState, type HealthState } from './healthStatus';

// システムの状態の画面の Presenter。/api/health を呼び、backend と DB の状態を表示用に変える
export function useSystemStatusPresenter(): { viewProps: SystemStatusViewProps } {
  const [state, setState] = useState<HealthState>({ kind: 'loading' });

  useEffect(() => {
    // 画面を離れた後に結果が返ってきても、状態を更新しない
    let cancelled = false;
    fetchHealth()
      .then((health) => {
        if (!cancelled) setState({ kind: 'loaded', health });
      })
      .catch((error: unknown) => {
        if (!cancelled) setState(toHealthErrorState(error));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { viewProps: { health: toHealthDisplay(state) } };
}
