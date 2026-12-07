import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useLlmModelListPresenter } from '../../../../src/pages/admin/llm-models/useLlmModelListPresenter';
import { deleteLlmModel, fetchLlmModels } from '../../../../src/services/admin/llmModelsApi';
import { LLM_GEMMA, LLM_QWEN } from '../../../helpers/adminFixtures';
import { createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/llmModelsApi', () => ({
  fetchLlmModels: vi.fn(),
  deleteLlmModel: vi.fn(),
}));

async function renderLoaded() {
  const hook = renderHook(() => useLlmModelListPresenter(), { wrapper: createWrapper() });
  await waitFor(() => expect(hook.result.current.viewProps.status).toBeNull());
  return hook;
}

describe('useLlmModelListPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchLlmModels).mockResolvedValue([LLM_GEMMA, LLM_QWEN]);
  });

  it('LLM の一覧を、表示の形にして渡す', async () => {
    const { result } = await renderLoaded();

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

  it('削除の確認：許可しているプロジェクトがあれば、許可が残ることも伝える', async () => {
    const { result } = await renderLoaded();

    act(() => result.current.viewProps.onDelete('qwen2.5:0.5b'));
    expect(result.current.viewProps.confirm?.message).toBe(
      '「qwen2.5:0.5b」を Ollama から削除しますか？元に戻せません。2 個のプロジェクトで許可しています。許可は残るので、プロジェクトの詳細で外してください。',
    );

    act(() => result.current.viewProps.confirm?.onCancel());
    act(() => result.current.viewProps.onDelete('gemma3:270m'));
    expect(result.current.viewProps.confirm?.message).toBe(
      '「gemma3:270m」を Ollama から削除しますか？元に戻せません。',
    );
  });

  it('削除できたら、確認を閉じてお知らせを出し、一覧を取り直す', async () => {
    vi.mocked(deleteLlmModel).mockResolvedValue();
    const { result } = await renderLoaded();

    act(() => result.current.viewProps.onDelete('qwen2.5:0.5b'));
    act(() => result.current.viewProps.confirm?.onConfirm());

    await waitFor(() => expect(result.current.viewProps.confirm).toBeNull());
    expect(deleteLlmModel).toHaveBeenCalledWith('qwen2.5:0.5b');
    expect(result.current.viewProps.message).toEqual({
      kind: 'success',
      text: '「qwen2.5:0.5b」を削除しました',
    });
    await waitFor(() => expect(fetchLlmModels).toHaveBeenCalledTimes(2));
  });

  it('削除できなかったら、確認を閉じて API のメッセージを出し、一覧を取り直す', async () => {
    vi.mocked(deleteLlmModel).mockRejectedValue(
      new ApiError(404, 'x', { detail: 'LLM がありません：qwen2.5:0.5b' }),
    );
    const { result } = await renderLoaded();

    act(() => result.current.viewProps.onDelete('qwen2.5:0.5b'));
    act(() => result.current.viewProps.confirm?.onConfirm());

    await waitFor(() => expect(result.current.viewProps.confirm).toBeNull());
    expect(result.current.viewProps.message).toEqual({
      kind: 'error',
      text: 'LLM がありません：qwen2.5:0.5b',
    });
    await waitFor(() => expect(fetchLlmModels).toHaveBeenCalledTimes(2));
  });

  it('取り込めたら、許可の案内を付けたお知らせを出す', async () => {
    const { result } = await renderLoaded();

    act(() => result.current.onImported({ ...LLM_QWEN, name: 'new:latest' }));

    expect(result.current.viewProps.message).toEqual({
      kind: 'success',
      text: '「new:latest」を取り込みました。プロジェクトの詳細の「利用できる LLM」で許可すると、メンバーが使えます。',
    });
  });
});
