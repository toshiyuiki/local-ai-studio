import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import type { ImageAllowanceKind } from '../../../../src/pages/admin/projects/projectImageAllowances';
import { useProjectImageAllowancePresenter } from '../../../../src/pages/admin/projects/useProjectImageAllowancePresenter';
import {
  fetchImageModels,
  fetchLoras,
  fetchProjectImageModels,
  fetchProjectLoras,
  updateProjectImageModels,
  updateProjectLoras,
} from '../../../../src/services/admin/imageModelsApi';
import { adminQueryKeys } from '../../../../src/services/admin/queryKeys';
import { projectQueryKeys } from '../../../../src/services/projects/queryKeys';
import { projectImageAllowance } from '../../../helpers/adminFixtures';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/imageModelsApi', () => ({
  fetchImageModels: vi.fn(),
  fetchLoras: vi.fn(),
  fetchProjectImageModels: vi.fn(),
  fetchProjectLoras: vi.fn(),
  updateProjectImageModels: vi.fn(),
  updateProjectLoras: vi.fn(),
}));

async function renderLoaded(
  {
    kind = 'imageModels',
    imageEnabled = true,
  }: { kind?: ImageAllowanceKind; imageEnabled?: boolean } = {},
  client = createTestQueryClient(),
) {
  const { result } = renderHook(
    () => useProjectImageAllowancePresenter({ kind, projectId: 1, imageEnabled }),
    { wrapper: createWrapper({}, client) },
  );
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useProjectImageAllowancePresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchImageModels).mockResolvedValue([
      { name: 'a.safetensors', project_count: 0 },
      { name: 'v1-5.safetensors', project_count: 1 },
    ]);
    vi.mocked(fetchProjectImageModels).mockResolvedValue([
      projectImageAllowance('v1-5.safetensors'),
      projectImageAllowance('removed.safetensors'),
    ]);
    vi.mocked(fetchLoras).mockResolvedValue([{ name: 'lcm.safetensors', project_count: 0 }]);
    vi.mocked(fetchProjectLoras).mockResolvedValue([]);
  });

  it('ComfyUI のモデルと許可しているモデルを並べ、許可しているものにチェックを付ける', async () => {
    const result = await renderLoaded();

    expect(result.current.viewProps.texts.heading).toBe('利用できる画像生成モデル');
    expect(result.current.viewProps.items).toEqual([
      { name: 'a.safetensors', label: 'a.safetensors', checked: false },
      {
        name: 'removed.safetensors',
        label: 'removed.safetensors（ComfyUI にありません）',
        checked: true,
      },
      { name: 'v1-5.safetensors', label: 'v1-5.safetensors', checked: true },
    ]);
    expect(result.current.viewProps.notices).toEqual([]);
    expect(result.current.viewProps.canSave).toBe(false);
    expect(fetchLoras).not.toHaveBeenCalled();
  });

  it('LoRA の区画は、LoRA の一覧と許可を使う', async () => {
    const result = await renderLoaded({ kind: 'loras' });

    expect(result.current.viewProps.texts.heading).toBe('利用できる LoRA');
    expect(result.current.viewProps.items).toEqual([
      { name: 'lcm.safetensors', label: 'lcm.safetensors', checked: false },
    ]);
    expect(fetchProjectLoras).toHaveBeenCalledWith(1);
    expect(fetchImageModels).not.toHaveBeenCalled();
  });

  it('画像生成が無効なときは、区画ごとの注意を出す', async () => {
    const models = await renderLoaded({ imageEnabled: false });
    expect(models.current.viewProps.notices).toEqual([
      '画像生成が無効のため、メンバーはこの画像生成モデルを使えません',
    ]);

    const loras = await renderLoaded({ kind: 'loras', imageEnabled: false });
    expect(loras.current.viewProps.notices).toEqual([
      '画像生成が無効のため、メンバーはこの LoRA を使えません',
    ]);
  });

  it('ComfyUI の一覧を取得できないときは、許可しているものだけを並べ、注意を出す', async () => {
    vi.mocked(fetchImageModels).mockRejectedValue(new ApiError(503, 'x'));

    const result = await renderLoaded();

    await waitFor(() =>
      expect(result.current.viewProps.notices).toEqual([
        'ComfyUI に接続できません。許可を外すことだけができます',
      ]),
    );
    expect(result.current.viewProps.items.map((item) => item.label)).toEqual([
      'removed.safetensors',
      'v1-5.safetensors',
    ]);
  });

  it('変えたら保存でき、名前の順で PUT する。保存したらプロジェクトの画面のキャッシュを消し、一覧を取り直す', async () => {
    const client = createTestQueryClient();
    client.setQueryData(projectQueryKeys.detail(1), { id: 1 });
    vi.mocked(updateProjectImageModels).mockResolvedValue([
      projectImageAllowance('a.safetensors'),
      projectImageAllowance('v1-5.safetensors'),
    ]);
    const result = await renderLoaded({}, client);
    expect(fetchImageModels).toHaveBeenCalledTimes(1);

    act(() => result.current.viewProps.onChange('removed.safetensors', false));
    act(() => result.current.viewProps.onChange('a.safetensors', true));
    expect(result.current.viewProps.canSave).toBe(true);
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({ kind: 'success', text: '保存しました' }),
    );
    expect(updateProjectImageModels).toHaveBeenCalledWith(1, ['a.safetensors', 'v1-5.safetensors']);
    expect(result.current.viewProps.canSave).toBe(false);
    expect(client.getQueryData(adminQueryKeys.projectImageModels(1))).toHaveLength(2);
    expect(client.getQueryData(projectQueryKeys.detail(1))).toBeUndefined();
    await waitFor(() => expect(fetchImageModels).toHaveBeenCalledTimes(2));
  });

  it('LoRA の区画で保存すると、LoRA の API で PUT する', async () => {
    vi.mocked(updateProjectLoras).mockResolvedValue([projectImageAllowance('lcm.safetensors')]);
    const result = await renderLoaded({ kind: 'loras' });

    act(() => result.current.viewProps.onChange('lcm.safetensors', true));
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({ kind: 'success', text: '保存しました' }),
    );
    expect(updateProjectLoras).toHaveBeenCalledWith(1, ['lcm.safetensors']);
    expect(updateProjectImageModels).not.toHaveBeenCalled();
  });

  it('400 のときは API のメッセージを出し、ComfyUI の一覧を取り直す', async () => {
    vi.mocked(updateProjectImageModels).mockRejectedValue(
      new ApiError(400, 'x', { detail: 'ComfyUI にないモデルは許可できません：a.safetensors' }),
    );
    const result = await renderLoaded();
    expect(fetchImageModels).toHaveBeenCalledTimes(1);

    act(() => result.current.viewProps.onChange('a.safetensors', true));
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({
        kind: 'error',
        text: 'ComfyUI にないモデルは許可できません：a.safetensors',
      }),
    );
    await waitFor(() => expect(fetchImageModels).toHaveBeenCalledTimes(2));
  });

  it('409 のときは、今の許可を取り直す', async () => {
    vi.mocked(updateProjectImageModels).mockRejectedValue(
      new ApiError(409, 'x', { detail: 'ほかの変更と重なりました。もう一度保存してください' }),
    );
    const result = await renderLoaded();
    expect(fetchProjectImageModels).toHaveBeenCalledTimes(1);

    act(() => result.current.viewProps.onChange('a.safetensors', true));
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({
        kind: 'error',
        text: 'ほかの変更と重なりました。もう一度保存してください',
      }),
    );
    await waitFor(() => expect(fetchProjectImageModels).toHaveBeenCalledTimes(2));
  });

  it('許可を読み込めないときは、エラーの表示にする', async () => {
    vi.mocked(fetchProjectImageModels).mockRejectedValue(new ApiError(500, 'x'));

    const { result } = renderHook(
      () =>
        useProjectImageAllowancePresenter({
          kind: 'imageModels',
          projectId: 1,
          imageEnabled: true,
        }),
      { wrapper: createWrapper() },
    );

    await waitFor(() =>
      expect(result.current.viewProps.status).toEqual({
        kind: 'error',
        message: '利用できる画像生成モデルを読み込めませんでした（500）',
      }),
    );
  });
});
