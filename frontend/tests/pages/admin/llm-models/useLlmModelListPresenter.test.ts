import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useLlmModelListPresenter } from '../../../../src/pages/admin/llm-models/useLlmModelListPresenter';
import { fetchLlmModels } from '../../../../src/services/admin/llmModelsApi';
import { LLM_GEMMA, LLM_QWEN } from '../../../helpers/adminFixtures';
import { createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/llmModelsApi', () => ({ fetchLlmModels: vi.fn() }));

describe('useLlmModelListPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('LLM の一覧を、表示の形にして渡す', async () => {
    vi.mocked(fetchLlmModels).mockResolvedValue([LLM_GEMMA, LLM_QWEN]);

    const { result } = renderHook(() => useLlmModelListPresenter(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.viewProps.status).toBeNull());

    expect(result.current.viewProps.rows).toEqual([
      expect.objectContaining({
        name: 'gemma3:270m',
        parameterSize: 'ー',
        size: '278.0 MB',
        projectCount: 0,
      }),
      expect.objectContaining({
        name: 'qwen2.5:0.5b',
        parameterSize: '494.03M',
        size: '379.4 MB',
        projectCount: 2,
      }),
    ]);
  });

  it('503 のときは「Ollama に接続できません（503）」', async () => {
    vi.mocked(fetchLlmModels).mockRejectedValue(new ApiError(503, 'x'));

    const { result } = renderHook(() => useLlmModelListPresenter(), { wrapper: createWrapper() });

    await waitFor(() =>
      expect(result.current.viewProps.status).toEqual({
        kind: 'error',
        message: 'Ollama に接続できません（503）',
      }),
    );
  });
});
