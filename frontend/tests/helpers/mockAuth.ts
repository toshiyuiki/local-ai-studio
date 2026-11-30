import { vi } from 'vitest';
import type { AuthState, useAuth } from '../../src/contexts/AuthContext';

// Presenter のテストで、AuthContext（useAuth）の代わりに返す値を作る。
// テストのファイルで vi.mock('.../src/contexts/AuthContext') をしてから使う

type AuthContextValue = ReturnType<typeof useAuth>;

/** useAuth が返す値（操作はすべて vi.fn） */
export function authValue(state: AuthState): AuthContextValue {
  return {
    state,
    login: vi.fn(() => Promise.resolve()),
    logout: vi.fn(() => Promise.resolve()),
    reload: vi.fn(),
    refreshMe: vi.fn(() => Promise.resolve()),
  };
}
