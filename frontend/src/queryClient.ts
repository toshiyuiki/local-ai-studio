import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api/client';

// TanStack Query の既定の設定（11_screen_user_project.md の「7.」）

/** 失敗したときに、もう一度試すか（4xx はしない。それ以外は1回だけ） */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 1;
}

/** QueryClient を作る（main.tsx で1つ作る。テストでは、テストごとに作る） */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        // ウィンドウに戻ったときに取り直さない（入力中のフォームが変わらないように）
        refetchOnWindowFocus: false,
      },
    },
  });
}
