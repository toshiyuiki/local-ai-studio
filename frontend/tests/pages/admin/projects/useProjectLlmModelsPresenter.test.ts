import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useProjectLlmModelsPresenter } from '../../../../src/pages/admin/projects/useProjectLlmModelsPresenter';
import {
  fetchLlmModels,
  fetchProjectLlmModels,
  updateProjectLlmModels,
} from '../../../../src/services/admin/llmModelsApi';
import { adminQueryKeys } from '../../../../src/services/admin/queryKeys';
import { projectQueryKeys } from '../../../../src/services/projects/queryKeys';
import { LLM_GEMMA, LLM_QWEN, projectLlmModel } from '../../../helpers/adminFixtures';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/llmModelsApi', () => ({
  fetchLlmModels: vi.fn(),
  fetchProjectLlmModels: vi.fn(),
  updateProjectLlmModels: vi.fn(),
}));

async function renderLoaded(
  { chatEnabled = true, ragEnabled = false }: { chatEnabled?: boolean; ragEnabled?: boolean } = {},
  client = createTestQueryClient(),
) {
  const { result } = renderHook(
    () => useProjectLlmModelsPresenter({ projectId: 1, chatEnabled, ragEnabled }),
    { wrapper: createWrapper({}, client) },
  );
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useProjectLlmModelsPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchLlmModels).mockResolvedValue([LLM_GEMMA, LLM_QWEN]);
    vi.mocked(fetchProjectLlmModels).mockResolvedValue([
      projectLlmModel('qwen2.5:0.5b'),
      projectLlmModel('removed:1b'),
    ]);
  });

  it('Ollama の LLM と許可している LLM を並べ、許可しているものにチェックを付ける', async () => {
    const result = await renderLoaded();

    expect(result.current.viewProps.models).toEqual([
      { name: 'gemma3:270m', label: 'gemma3:270m', checked: false },
      { name: 'qwen2.5:0.5b', label: 'qwen2.5:0.5b', checked: true },
      { name: 'removed:1b', label: 'removed:1b（Ollama にありません）', checked: true },
    ]);
    expect(result.current.viewProps.notices).toEqual([]);
    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('チャットと RAG の両方が無効なときは、注意を出す', async () => {
    const result = await renderLoaded({ chatEnabled: false, ragEnabled: false });

    expect(result.current.viewProps.notices).toEqual([
      'チャットと RAG が無効のため、メンバーはこの LLM を使えません',
    ]);
  });

  it('チャットが無効でも RAG が有効なら、注意を出さない（RAG でも LLM を使うため）', async () => {
    const result = await renderLoaded({ chatEnabled: false, ragEnabled: true });

    expect(result.current.viewProps.notices).toEqual([]);
  });

  it('Ollama の一覧を取得できないときは、許可している LLM だけを並べ、注意を出す', async () => {
    vi.mocked(fetchLlmModels).mockRejectedValue(new ApiError(503, 'x'));

    const result = await renderLoaded();

    await waitFor(() =>
      expect(result.current.viewProps.notices).toEqual([
        'Ollama に接続できません。許可を外すことだけができます',
      ]),
    );
    expect(result.current.viewProps.models.map((model) => model.label)).toEqual([
      'qwen2.5:0.5b',
      'removed:1b',
    ]);
  });

  it('変えたら保存でき、名前の順で PUT する。保存したらプロジェクトの画面のキャッシュを消す', async () => {
    const client = createTestQueryClient();
    client.setQueryData(projectQueryKeys.detail(1), { id: 1 });
    vi.mocked(updateProjectLlmModels).mockResolvedValue([
      projectLlmModel('gemma3:270m'),
      projectLlmModel('qwen2.5:0.5b'),
    ]);
    const result = await renderLoaded({}, client);

    act(() => result.current.viewProps.onChange('removed:1b', false));
    act(() => result.current.viewProps.onChange('gemma3:270m', true));
    expect(result.current.viewProps.canSave).toBe(true);
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({ kind: 'success', text: '保存しました' }),
    );
    expect(updateProjectLlmModels).toHaveBeenCalledWith(1, ['gemma3:270m', 'qwen2.5:0.5b']);
    expect(result.current.viewProps.canSave).toBe(false);
    expect(client.getQueryData(adminQueryKeys.projectLlmModels(1))).toHaveLength(2);
    expect(client.getQueryData(projectQueryKeys.detail(1))).toBeUndefined();
  });

  it('チェックを元に戻したら、保存できない', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.onChange('gemma3:270m', true));
    act(() => result.current.viewProps.onChange('gemma3:270m', false));

    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('400 のときは API のメッセージを出し、Ollama の一覧を取り直す', async () => {
    vi.mocked(updateProjectLlmModels).mockRejectedValue(
      new ApiError(400, 'x', { detail: 'Ollama にないモデルは許可できません：gemma3:270m' }),
    );
    const result = await renderLoaded();
    expect(fetchLlmModels).toHaveBeenCalledTimes(1);

    act(() => result.current.viewProps.onChange('gemma3:270m', true));
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({
        kind: 'error',
        text: 'Ollama にないモデルは許可できません：gemma3:270m',
      }),
    );
    await waitFor(() => expect(fetchLlmModels).toHaveBeenCalledTimes(2));
  });

  it('400 のあと、Ollama の一覧から消えたモデルはチェックの入力からも外れ、保存できなくなる', async () => {
    vi.mocked(updateProjectLlmModels).mockRejectedValue(
      new ApiError(400, 'x', { detail: 'Ollama にないモデルは許可できません：gemma3:270m' }),
    );
    const result = await renderLoaded();
    vi.mocked(fetchLlmModels).mockResolvedValue([LLM_QWEN]);

    act(() => result.current.viewProps.onChange('gemma3:270m', true));
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.models.map((model) => model.name)).toEqual([
        'qwen2.5:0.5b',
        'removed:1b',
      ]),
    );
    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('409 のときは、今の許可を取り直す', async () => {
    vi.mocked(updateProjectLlmModels).mockRejectedValue(
      new ApiError(409, 'x', { detail: 'ほかの変更と重なりました。もう一度保存してください' }),
    );
    const result = await renderLoaded();
    expect(fetchProjectLlmModels).toHaveBeenCalledTimes(1);

    act(() => result.current.viewProps.onChange('gemma3:270m', true));
    act(() => result.current.viewProps.onSave());

    await waitFor(() => expect(fetchProjectLlmModels).toHaveBeenCalledTimes(2));
    expect(result.current.viewProps.message).toEqual({
      kind: 'error',
      text: 'ほかの変更と重なりました。もう一度保存してください',
    });
  });

  it('Ollama の一覧の最初の取得中は、読み込み中と表示する', async () => {
    vi.mocked(fetchLlmModels).mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(
      () => useProjectLlmModelsPresenter({ projectId: 1, chatEnabled: true, ragEnabled: false }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(fetchProjectLlmModels).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(result.current.viewProps.status).toEqual({ kind: 'loading' });
  });

  it('Ollama の一覧を取り直している間は、接続できない旨の注意を出さない', async () => {
    vi.mocked(fetchLlmModels).mockRejectedValue(new ApiError(503, 'x'));
    vi.mocked(updateProjectLlmModels).mockRejectedValue(new ApiError(503, 'x'));
    const result = await renderLoaded();
    await waitFor(() => expect(result.current.viewProps.notices).toHaveLength(1));
    vi.mocked(fetchLlmModels).mockReturnValue(new Promise(() => {}));

    act(() => result.current.viewProps.onChange('removed:1b', false));
    act(() => result.current.viewProps.onSave());

    await waitFor(() => expect(fetchLlmModels).toHaveBeenCalledTimes(2));
    expect(result.current.viewProps.notices).toEqual([]);
  });

  it('一度取得したあとに取り直しで失敗したら、古い一覧を使わず、許可している LLM だけを並べる', async () => {
    const client = createTestQueryClient();
    const result = await renderLoaded({}, client);
    vi.mocked(fetchLlmModels).mockRejectedValue(new ApiError(503, 'x'));

    await act(() => client.refetchQueries({ queryKey: adminQueryKeys.llmModels }));

    await waitFor(() =>
      expect(result.current.viewProps.notices).toEqual([
        'Ollama に接続できません。許可を外すことだけができます',
      ]),
    );
    expect(result.current.viewProps.models.map((model) => model.label)).toEqual([
      'qwen2.5:0.5b',
      'removed:1b',
    ]);
  });
});
