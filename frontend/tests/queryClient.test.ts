import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api/client';
import { createQueryClient, shouldRetry } from '../src/queryClient';

describe('queryClient', () => {
  it.each([400, 401, 403, 404, 409, 422, 499])('%d のときは再試行しない', (status) => {
    expect(shouldRetry(0, new ApiError(status, 'x'))).toBe(false);
  });

  it('それ以外（500・接続できない）は1回だけ再試行する', () => {
    expect(shouldRetry(0, new ApiError(500, 'x'))).toBe(true);
    expect(shouldRetry(1, new ApiError(500, 'x'))).toBe(false);
    expect(shouldRetry(0, new TypeError('Failed to fetch'))).toBe(true);
    expect(shouldRetry(1, new TypeError('Failed to fetch'))).toBe(false);
  });

  it('ウィンドウに戻ったときに取り直さない', () => {
    const client = createQueryClient();
    expect(client.getDefaultOptions().queries?.refetchOnWindowFocus).toBe(false);
    expect(client.getDefaultOptions().queries?.retry).toBe(shouldRetry);
  });
});
