import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { createQueryClient } from '../../src/queryClient';

/**
 * テストごとに新しい QueryClient を作る（11_screen_user_project.md の「7.」）。
 * 既定の設定を使い、再試行だけはしない（テストを待たせないため）
 */
export function createTestQueryClient(): QueryClient {
  const client = createQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: false } });
  return client;
}

/**
 * Presenter のテスト（renderHook）で使う wrapper を作る。
 * QueryClient と MemoryRouter で包み、`pattern`（例：`/admin/users/:userId`）の画面として `path` を開く
 */
export function createWrapper(
  { pattern = '*', path = '/' }: { pattern?: string; path?: string } = {},
  client: QueryClient = createTestQueryClient(),
) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={pattern} element={children} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
  };
}
