import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import type { GenerationListItemBase } from '../../../src/components/generations/GenerationListView';
import {
  useGenerationList,
  type GenerationListApi,
} from '../../../src/components/generations/useGenerationList';
import { createTestQueryClient, createWrapper } from '../../helpers/queryClient';

// 生成の一覧の共通のフック（06_frontend_architecture.md の「11.」の③）。
// 画面ごとの動き（文言・API）は各画面の use*Presenter.test.ts で確かめる。ここでは、画面から渡す値の使い方と、
// プロジェクトを切り替えたときに一覧の上のエラー・削除の確認を捨てることを確かめる

/** テストで使う生成（一覧の処理に使う値だけ） */
type TestGeneration = { id: number; status: 'completed' | 'running'; label: string };

type TestItem = GenerationListItemBase & { label: string };

function testGeneration(overrides: Partial<TestGeneration> = {}): TestGeneration {
  return { id: 7, status: 'completed', label: '完了した生成', ...overrides };
}

const queryKey = (projectId: number) => ['test-generations', projectId] as const;

const api = {
  queryKey,
  fetchList: vi.fn<(projectId: number) => Promise<TestGeneration[]>>(),
  cancel: vi.fn<(projectId: number, id: number) => Promise<unknown>>(),
  remove: vi.fn<(projectId: number, id: number) => Promise<unknown>>(),
} satisfies GenerationListApi<TestGeneration>;

const toItem = vi.fn((generation: TestGeneration, projectId: number, now: number): TestItem => ({
  id: generation.id,
  status: generation.status,
  statusText: `${generation.status}（${projectId}）`,
  statusTone: null,
  createdAt: String(now),
  canCancel: generation.status === 'running',
  canReuse: generation.status !== 'running',
  label: generation.label,
}));

const onReuse = vi.fn<(generation: TestGeneration) => void>();

function renderList({ enabled = true }: { enabled?: boolean } = {}) {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const hook = renderHook(
    ({ projectId }: { projectId: number }) =>
      useGenerationList({
        projectId,
        enabled,
        api,
        toItem,
        emptyMessage: 'まだ生成していません',
        deleteConfirmMessage: 'この生成を削除します',
        onReuse,
      }),
    { wrapper: createWrapper({}, queryClient), initialProps: { projectId: 1 } },
  );
  return { ...hook, invalidate };
}

/** 一覧を読み込むまで待つ */
async function renderLoaded() {
  const rendered = renderList();
  await waitFor(() => expect(rendered.result.current.listViewProps.status).toBeNull());
  return rendered;
}

function invalidatedKeys(invalidate: ReturnType<typeof renderList>['invalidate']) {
  return invalidate.mock.calls.map(([filters]) => filters?.queryKey);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useGenerationList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchList.mockResolvedValue([testGeneration()]);
  });

  it('無効なら一覧を取得しない', () => {
    const { result } = renderList({ enabled: false });

    expect(api.fetchList).not.toHaveBeenCalled();
    expect(result.current.listViewProps.items).toEqual([]);
  });

  it('画面の API で一覧を取得し、画面の関数で 1 件を作り、画面の文言を渡す', async () => {
    const { result } = await renderLoaded();

    expect(api.fetchList).toHaveBeenCalledWith(1);
    expect(toItem).toHaveBeenCalledWith(testGeneration(), 1, expect.any(Number));
    expect(result.current.listViewProps.items).toEqual([
      expect.objectContaining({ id: 7, label: '完了した生成', statusText: 'completed（1）' }),
    ]);
    expect(result.current.listViewProps.emptyMessage).toBe('まだ生成していません');
    expect(result.current.generationsQuery.data).toEqual([testGeneration()]);

    act(() => result.current.listViewProps.onDelete(7));
    expect(result.current.listViewProps.confirm).toMatchObject({
      title: '生成を削除する',
      message: 'この生成を削除します',
      confirmLabel: '削除する',
      danger: true,
    });
  });

  it('「同じ設定で入力」は、押した生成を画面に渡す。一覧にない生成なら何もしない', async () => {
    const { result } = await renderLoaded();

    act(() => result.current.listViewProps.onReuse(7));
    expect(onReuse).toHaveBeenCalledWith(testGeneration());

    act(() => result.current.listViewProps.onReuse(99));
    expect(onReuse).toHaveBeenCalledTimes(1);
  });

  it('取り消し・削除は、画面の API で送り、画面の問い合わせのキーで一覧を取り直す', async () => {
    api.fetchList.mockResolvedValue([
      testGeneration({ id: 8, status: 'running' }),
      testGeneration(),
    ]);
    api.cancel.mockResolvedValue(undefined);
    api.remove.mockResolvedValue(undefined);
    const { result, invalidate } = await renderLoaded();

    act(() => result.current.listViewProps.onCancel(8));
    await waitFor(() => expect(api.cancel).toHaveBeenCalledWith(1, 8));
    await waitFor(() => expect(invalidatedKeys(invalidate)).toContainEqual(queryKey(1)));

    invalidate.mockClear();
    act(() => result.current.listViewProps.onDelete(7));
    act(() => result.current.listViewProps.confirm?.onConfirm());
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith(1, 7));
    await waitFor(() => expect(result.current.listViewProps.confirm).toBeNull());
    expect(invalidatedKeys(invalidate)).toContainEqual(queryKey(1));
  });

  it('ほかのプロジェクトへ移ったら、一覧の上のエラーと削除の確認を捨てる', async () => {
    api.fetchList.mockResolvedValue([
      testGeneration({ id: 8, status: 'running' }),
      testGeneration(),
    ]);
    api.cancel.mockRejectedValue(new ApiError(409, 'x', { detail: 'すでに終わっています' }));
    const rendered = await renderLoaded();
    const { result } = rendered;
    act(() => result.current.listViewProps.onCancel(8));
    await waitFor(() => expect(result.current.listViewProps.message).toBe('すでに終わっています'));
    // 削除の確認を開くと、一覧の上のエラーは消える。もう一度取り消しを失敗させて、両方がある状態にする
    act(() => result.current.listViewProps.onDelete(7));
    act(() => result.current.listViewProps.onCancel(8));
    await waitFor(() => expect(result.current.listViewProps.message).toBe('すでに終わっています'));
    expect(result.current.listViewProps.confirm).not.toBeNull();

    rendered.rerender({ projectId: 2 });

    expect(result.current.listViewProps.message).toBeNull();
    expect(result.current.listViewProps.confirm).toBeNull();
    await waitFor(() => expect(api.fetchList).toHaveBeenCalledWith(2));
  });

  it('削除の途中に切り替えたら、失敗しても移った先にエラーを出さず、送ったプロジェクトの一覧を取り直す', async () => {
    const remove = deferred<unknown>();
    api.remove.mockReturnValue(remove.promise);
    const rendered = await renderLoaded();
    const { result, invalidate } = rendered;
    act(() => result.current.listViewProps.onDelete(7));
    act(() => result.current.listViewProps.confirm?.onConfirm());
    await waitFor(() => expect(result.current.listViewProps.busyId).toBe(7));

    rendered.rerender({ projectId: 2 });
    await waitFor(() => expect(result.current.listViewProps.status).toBeNull());
    expect(result.current.listViewProps.busyId).toBeNull();

    await act(async () => remove.reject(new ApiError(409, 'x', { detail: '削除できません' })));

    expect(result.current.listViewProps.message).toBeNull();
    expect(invalidatedKeys(invalidate)).toContainEqual(queryKey(1));
    expect(invalidatedKeys(invalidate)).not.toContainEqual(queryKey(2));
  });
});
