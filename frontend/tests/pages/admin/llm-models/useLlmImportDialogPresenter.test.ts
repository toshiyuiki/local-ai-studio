import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useLlmImportDialogPresenter } from '../../../../src/pages/admin/llm-models/useLlmImportDialogPresenter';
import { MODEL_NAME_RULE_MESSAGE } from '../../../../src/services/admin/llmImportName';
import { importLlmFile } from '../../../../src/services/admin/llmModelsApi';
import { LLM_QWEN } from '../../../helpers/adminFixtures';
import { createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/llmModelsApi', () => ({ importLlmFile: vi.fn() }));

const FILE_NAME = 'SmolLM2-360M-Instruct-Q4_K_M.gguf';

function renderPresenter() {
  const onClose = vi.fn();
  const onImported = vi.fn();
  const hook = renderHook(
    () => useLlmImportDialogPresenter({ fileName: FILE_NAME, onClose, onImported }),
    { wrapper: createWrapper() },
  );
  return { ...hook, onClose, onImported };
}

describe('useLlmImportDialogPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ファイル名から作ったモデル名の案を入れておく。空のときは「取り込む」を押せない', () => {
    const { result } = renderPresenter();

    expect(result.current.viewProps.fileName).toBe(FILE_NAME);
    expect(result.current.viewProps.modelName).toBe('smollm2-360m-instruct-q4_k_m');
    expect(result.current.viewProps.canSubmit).toBe(true);

    act(() => result.current.viewProps.onModelNameChange(''));
    expect(result.current.viewProps.canSubmit).toBe(false);
  });

  it('決まりに合わない名前は、送らずに入力欄の下にエラーを出す', () => {
    const { result } = renderPresenter();

    act(() => result.current.viewProps.onModelNameChange('Smol LM'));
    act(() => result.current.viewProps.onSubmit());

    expect(result.current.viewProps.nameError).toBe(MODEL_NAME_RULE_MESSAGE);
    expect(importLlmFile).not.toHaveBeenCalled();
    // 直すとエラーを消す
    act(() => result.current.viewProps.onModelNameChange('smol'));
    expect(result.current.viewProps.nameError).toBeUndefined();
  });

  it('取り込みの途中は閉じられず、取り込めたら onImported を呼ぶ', async () => {
    let resolve: (value: typeof LLM_QWEN) => void = () => {};
    vi.mocked(importLlmFile).mockReturnValue(new Promise((r) => (resolve = r)));
    const { result, onClose, onImported } = renderPresenter();

    act(() => result.current.viewProps.onSubmit());
    await waitFor(() => expect(result.current.viewProps.submitting).toBe(true));
    expect(result.current.viewProps.canSubmit).toBe(false);
    act(() => result.current.viewProps.onCancel());
    expect(onClose).not.toHaveBeenCalled();
    expect(importLlmFile).toHaveBeenCalledWith(
      { file_name: FILE_NAME, model_name: 'smollm2-360m-instruct-q4_k_m' },
      expect.anything(),
    );

    const model = { ...LLM_QWEN, name: 'smollm2-360m-instruct-q4_k_m:latest' };
    await act(async () => resolve(model));

    await waitFor(() => expect(onImported).toHaveBeenCalledWith(model));
  });

  it('409 などは、ダイアログの中に API のメッセージを出す（閉じない）', async () => {
    vi.mocked(importLlmFile).mockRejectedValue(
      new ApiError(409, 'x', { detail: '同じ名前のモデルがすでにあります：smol:latest' }),
    );
    const { result, onClose } = renderPresenter();

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() =>
      expect(result.current.viewProps.errorMessage).toBe(
        '同じ名前のモデルがすでにあります：smol:latest',
      ),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('422 は、入力欄の下にモデル名の決まりを出す', async () => {
    vi.mocked(importLlmFile).mockRejectedValue(new ApiError(422, 'x', { detail: [] }));
    const { result } = renderPresenter();

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(result.current.viewProps.nameError).toBe(MODEL_NAME_RULE_MESSAGE));
    expect(result.current.viewProps.errorMessage).toBeNull();
  });

  it('取り込みの途中でなければ、キャンセルで閉じる', () => {
    const { result, onClose } = renderPresenter();

    act(() => result.current.viewProps.onCancel());

    expect(onClose).toHaveBeenCalled();
  });
});
