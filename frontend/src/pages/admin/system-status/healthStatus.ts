import { ApiError } from '../../../api/client';
import { isHealthResponse } from '../../../services/health/healthApi';
import type { HealthResponse } from '../../../services/health/types';

// システムの状態の画面だけで使う Model（ヘルスチェックの結果を、画面の表示に変える）

/** ヘルスチェックの取得の状態 */
export type HealthState =
  | { kind: 'loading' }
  | { kind: 'loaded'; health: HealthResponse }
  | { kind: 'error'; message: string; health?: HealthResponse };

/** 画面に表示する内容 */
export type HealthDisplay =
  { loading: true } | { loading: false; backend: string; db: string; errorMessage: string | null };

/** API の値を画面の表示に変える */
export function statusLabel(value: 'ok' | 'error' | undefined): string {
  if (value === 'ok') return '正常';
  if (value === 'error') return '異常';
  return '不明';
}

/** 取得に失敗したときの状態を作る */
export function toHealthErrorState(error: unknown): HealthState {
  if (error instanceof ApiError) {
    // DB 異常時は 503 で {"status":"error","db":"error"} が返るので、本文があれば状態も表示する
    return {
      kind: 'error',
      message: error.message,
      health: isHealthResponse(error.body) ? error.body : undefined,
    };
  }
  return { kind: 'error', message: 'backend に接続できませんでした' };
}

/** 取得の状態から、画面に表示する内容を作る */
export function toHealthDisplay(state: HealthState): HealthDisplay {
  if (state.kind === 'loading') return { loading: true };
  // エラーのときは backend を「異常」とする。本文が読めないエラー（接続できない等）のときは DB を「不明」とする
  const backendStatus = state.kind === 'error' ? 'error' : state.health.status;
  return {
    loading: false,
    backend: statusLabel(backendStatus),
    db: statusLabel(state.health?.db),
    errorMessage: state.kind === 'error' ? state.message : null,
  };
}
