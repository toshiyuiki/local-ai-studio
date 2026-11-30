import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useSystemStatusPresenter } from '../../../../src/pages/admin/system-status/useSystemStatusPresenter';
import { fetchHealth } from '../../../../src/services/health/healthApi';

vi.mock('../../../../src/services/health/healthApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/services/health/healthApi')>()),
  fetchHealth: vi.fn(),
}));

describe('useSystemStatusPresenter', () => {
  beforeEach(() => {
    vi.mocked(fetchHealth).mockReset();
  });

  it('最初は確認中で、取得できたら状態を渡す', async () => {
    vi.mocked(fetchHealth).mockResolvedValue({ status: 'ok', db: 'ok' });

    const { result } = renderHook(() => useSystemStatusPresenter());

    expect(result.current.viewProps.health).toEqual({ loading: true });
    await waitFor(() =>
      expect(result.current.viewProps.health).toEqual({
        loading: false,
        backend: '正常',
        db: '正常',
        errorMessage: null,
      }),
    );
    expect(fetchHealth).toHaveBeenCalledTimes(1);
  });

  it('DB 異常（503）のときは、本文の状態とエラーを渡す', async () => {
    vi.mocked(fetchHealth).mockRejectedValue(
      new ApiError(503, 'API エラー（503）', { status: 'error', db: 'error' }),
    );

    const { result } = renderHook(() => useSystemStatusPresenter());

    await waitFor(() =>
      expect(result.current.viewProps.health).toEqual({
        loading: false,
        backend: '異常',
        db: '異常',
        errorMessage: 'API エラー（503）',
      }),
    );
  });
});
