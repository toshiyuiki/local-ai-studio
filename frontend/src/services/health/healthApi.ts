import { apiFetch } from '../../api/client';
import type { HealthResponse } from './types';

/** backend と DB の状態を取得する（DB 異常時は 503 で status・db とも "error"） */
export function fetchHealth(): Promise<HealthResponse> {
  return apiFetch<HealthResponse>('/health');
}

/** 値が /api/health のレスポンスの形かどうか（503 のときの本文の判定に使う） */
export function isHealthResponse(value: unknown): value is HealthResponse {
  return typeof value === 'object' && value !== null && 'status' in value && 'db' in value;
}
