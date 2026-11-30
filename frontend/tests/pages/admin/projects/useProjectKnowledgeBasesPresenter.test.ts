import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useProjectKnowledgeBasesPresenter } from '../../../../src/pages/admin/projects/useProjectKnowledgeBasesPresenter';
import {
  fetchKnowledgeBases,
  fetchProjectKnowledgeBases,
  updateProjectKnowledgeBases,
} from '../../../../src/services/admin/knowledgeBasesApi';
import { adminQueryKeys } from '../../../../src/services/admin/queryKeys';
import { projectQueryKeys } from '../../../../src/services/projects/queryKeys';
import {
  ARCHIVED_KNOWLEDGE_BASE,
  KNOWLEDGE_BASE,
  projectKnowledgeBase,
} from '../../../helpers/adminFixtures';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/knowledgeBasesApi', () => ({
  fetchKnowledgeBases: vi.fn(),
  fetchProjectKnowledgeBases: vi.fn(),
  updateProjectKnowledgeBases: vi.fn(),
}));

/** アーカイブしていない、割り当てていないナレッジ */
const GREETINGS = { ...KNOWLEDGE_BASE, id: 3, name: 'あいさつ集', project_count: 0 };

async function renderLoaded(ragEnabled = true, client = createTestQueryClient()) {
  const { result } = renderHook(
    () => useProjectKnowledgeBasesPresenter({ projectId: 1, ragEnabled }),
    { wrapper: createWrapper({}, client) },
  );
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useProjectKnowledgeBasesPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchKnowledgeBases).mockResolvedValue([
      KNOWLEDGE_BASE,
      ARCHIVED_KNOWLEDGE_BASE,
      GREETINGS,
    ]);
    vi.mocked(fetchProjectKnowledgeBases).mockResolvedValue([
      projectKnowledgeBase(ARCHIVED_KNOWLEDGE_BASE),
      projectKnowledgeBase(KNOWLEDGE_BASE),
    ]);
  });

  it('アーカイブしていないナレッジと、割り当てているナレッジを名前の順に並べ、割り当てにチェックを付ける', async () => {
    const result = await renderLoaded();

    expect(result.current.viewProps.knowledgeBases).toEqual([
      { id: 3, label: 'あいさつ集', checked: false },
      { id: 2, label: '古い規程（アーカイブ済み）', checked: true },
      { id: 1, label: '社内規程', checked: true },
    ]);
    expect(result.current.viewProps.notices).toEqual([]);
    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('RAG が無効なときは、注意を出す（設定はできる）', async () => {
    const result = await renderLoaded(false);

    expect(result.current.viewProps.notices).toEqual([
      'RAG が無効のため、メンバーはこのナレッジを使えません',
    ]);
    act(() => result.current.viewProps.onChange(3, true));
    expect(result.current.viewProps.canSave).toBe(true);
  });

  it('変えたら保存でき、ID の順で PUT する。保存したらキャッシュを最新にする', async () => {
    const client = createTestQueryClient();
    client.setQueryData(projectQueryKeys.detail(1), { id: 1 });
    vi.mocked(updateProjectKnowledgeBases).mockResolvedValue([
      projectKnowledgeBase(GREETINGS),
      projectKnowledgeBase(KNOWLEDGE_BASE),
    ]);
    const result = await renderLoaded(true, client);
    expect(fetchKnowledgeBases).toHaveBeenCalledTimes(1);

    act(() => result.current.viewProps.onChange(2, false));
    act(() => result.current.viewProps.onChange(3, true));
    expect(result.current.viewProps.canSave).toBe(true);
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({ kind: 'success', text: '保存しました' }),
    );
    expect(updateProjectKnowledgeBases).toHaveBeenCalledWith(1, [1, 3]);
    expect(result.current.viewProps.canSave).toBe(false);
    expect(client.getQueryData(adminQueryKeys.projectKnowledgeBases(1))).toHaveLength(2);
    expect(client.getQueryData(projectQueryKeys.detail(1))).toBeUndefined();
    // 割り当てたプロジェクトの数が変わるため、ナレッジの一覧を取り直す
    await waitFor(() => expect(fetchKnowledgeBases).toHaveBeenCalledTimes(2));
    // 割り当てを外したアーカイブ済みのナレッジは、並びから消える
    expect(result.current.viewProps.knowledgeBases.map((kb) => kb.id)).toEqual([3, 1]);
  });

  it('チェックを元に戻したら、保存できない', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.onChange(3, true));
    act(() => result.current.viewProps.onChange(3, false));

    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('400 のときは API のメッセージを出し、ナレッジの一覧と割り当てを取り直す', async () => {
    vi.mocked(updateProjectKnowledgeBases).mockRejectedValue(
      new ApiError(400, 'x', { detail: 'アーカイブしたナレッジは割り当てられません：あいさつ集' }),
    );
    const result = await renderLoaded();

    act(() => result.current.viewProps.onChange(3, true));
    // 送る前に、あいさつ集がアーカイブされた
    vi.mocked(fetchKnowledgeBases).mockResolvedValue([
      KNOWLEDGE_BASE,
      ARCHIVED_KNOWLEDGE_BASE,
      { ...GREETINGS, is_archived: true },
    ]);
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({
        kind: 'error',
        text: 'アーカイブしたナレッジは割り当てられません：あいさつ集',
      }),
    );
    await waitFor(() => expect(fetchKnowledgeBases).toHaveBeenCalledTimes(2));
    expect(fetchProjectKnowledgeBases).toHaveBeenCalledTimes(2);
    // 並びから消えたナレッジは、チェックの入力からも外れ、保存できなくなる
    await waitFor(() =>
      expect(result.current.viewProps.knowledgeBases.map((kb) => kb.id)).toEqual([2, 1]),
    );
    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('409 のときも、ナレッジの一覧と割り当てを取り直す', async () => {
    vi.mocked(updateProjectKnowledgeBases).mockRejectedValue(
      new ApiError(409, 'x', { detail: 'ほかの変更と重なりました。もう一度保存してください' }),
    );
    const result = await renderLoaded();

    act(() => result.current.viewProps.onChange(3, true));
    act(() => result.current.viewProps.onSave());

    await waitFor(() => expect(fetchProjectKnowledgeBases).toHaveBeenCalledTimes(2));
    expect(result.current.viewProps.message).toEqual({
      kind: 'error',
      text: 'ほかの変更と重なりました。もう一度保存してください',
    });
  });

  it('ナレッジの一覧の取得中は、読み込み中と表示する', async () => {
    vi.mocked(fetchKnowledgeBases).mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(
      () => useProjectKnowledgeBasesPresenter({ projectId: 1, ragEnabled: true }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(fetchProjectKnowledgeBases).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(result.current.viewProps.status).toEqual({ kind: 'loading' });
  });

  it('ナレッジが1つもないときは、空の並びを渡す', async () => {
    vi.mocked(fetchKnowledgeBases).mockResolvedValue([]);
    vi.mocked(fetchProjectKnowledgeBases).mockResolvedValue([]);

    const result = await renderLoaded();

    expect(result.current.viewProps.knowledgeBases).toEqual([]);
  });
});
