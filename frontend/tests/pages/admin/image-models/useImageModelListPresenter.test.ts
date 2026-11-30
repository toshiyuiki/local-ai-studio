import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useImageModelListPresenter } from '../../../../src/pages/admin/image-models/useImageModelListPresenter';
import { fetchImageModels, fetchLoras } from '../../../../src/services/admin/imageModelsApi';
import { createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/imageModelsApi', () => ({
  fetchImageModels: vi.fn(),
  fetchLoras: vi.fn(),
}));

function renderPresenter() {
  return renderHook(() => useImageModelListPresenter(), { wrapper: createWrapper() }).result;
}

describe('useImageModelListPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('画像生成モデルと LoRA の一覧を、表示の形にして渡す', async () => {
    vi.mocked(fetchImageModels).mockResolvedValue([{ name: 'v1-5.safetensors', project_count: 2 }]);
    vi.mocked(fetchLoras).mockResolvedValue([{ name: 'lcm.safetensors', project_count: 0 }]);

    const result = renderPresenter();
    await waitFor(() => expect(result.current.viewProps.imageModels.status).toBeNull());
    await waitFor(() => expect(result.current.viewProps.loras.status).toBeNull());

    expect(result.current.viewProps.imageModels.rows).toEqual([
      { name: 'v1-5.safetensors', projectCount: 2 },
    ]);
    expect(result.current.viewProps.loras.rows).toEqual([
      { name: 'lcm.safetensors', projectCount: 0 },
    ]);
  });

  it('503 のときは、その表だけ「ComfyUI に接続できません（503）」', async () => {
    vi.mocked(fetchImageModels).mockRejectedValue(new ApiError(503, 'x'));
    vi.mocked(fetchLoras).mockResolvedValue([]);

    const result = renderPresenter();

    await waitFor(() =>
      expect(result.current.viewProps.imageModels.status).toEqual({
        kind: 'error',
        message: 'ComfyUI に接続できません（503）',
      }),
    );
    await waitFor(() => expect(result.current.viewProps.loras.status).toBeNull());
  });

  it('「再読み込み」で、その表だけを取り直す', async () => {
    vi.mocked(fetchImageModels).mockRejectedValueOnce(new ApiError(503, 'x'));
    vi.mocked(fetchImageModels).mockResolvedValue([]);
    vi.mocked(fetchLoras).mockResolvedValue([]);

    const result = renderPresenter();
    await waitFor(() => expect(result.current.viewProps.imageModels.status?.kind).toBe('error'));

    result.current.viewProps.imageModels.onReload();

    await waitFor(() => expect(result.current.viewProps.imageModels.status).toBeNull());
    expect(fetchImageModels).toHaveBeenCalledTimes(2);
    expect(fetchLoras).toHaveBeenCalledTimes(1);
  });
});
