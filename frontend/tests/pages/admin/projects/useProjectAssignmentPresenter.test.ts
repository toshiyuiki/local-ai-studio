import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useProjectAssignmentPresenter } from '../../../../src/pages/admin/projects/useProjectAssignmentPresenter';
import {
  fetchImageLibraries,
  fetchProjectImageLibraries,
  updateProjectImageLibraries,
} from '../../../../src/services/admin/imageLibrariesApi';
import {
  fetchKnowledgeBases,
  fetchProjectKnowledgeBases,
  updateProjectKnowledgeBases,
} from '../../../../src/services/admin/knowledgeBasesApi';
import { adminQueryKeys } from '../../../../src/services/admin/queryKeys';
import { projectQueryKeys } from '../../../../src/services/projects/queryKeys';
import {
  ARCHIVED_IMAGE_LIBRARY,
  ARCHIVED_KNOWLEDGE_BASE,
  IMAGE_LIBRARY,
  KNOWLEDGE_BASE,
  projectImageLibrary,
  projectKnowledgeBase,
} from '../../../helpers/adminFixtures';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

// 「利用できるナレッジ」「利用できる画像ライブラリ」の区画の Presenter のテスト。
// kind ごとに API・問い合わせのキー・文言を取り違えていないかを、それぞれの kind で確かめる

vi.mock('../../../../src/services/admin/knowledgeBasesApi', () => ({
  fetchKnowledgeBases: vi.fn(),
  fetchProjectKnowledgeBases: vi.fn(),
  updateProjectKnowledgeBases: vi.fn(),
}));

vi.mock('../../../../src/services/admin/imageLibrariesApi', () => ({
  fetchImageLibraries: vi.fn(),
  fetchProjectImageLibraries: vi.fn(),
  updateProjectImageLibraries: vi.fn(),
}));

/** アーカイブしていない、割り当てていないナレッジ */
const GREETINGS = { ...KNOWLEDGE_BASE, id: 3, name: 'あいさつ集', project_count: 0 };

async function renderKnowledgeBasesLoaded(featureEnabled = true, client = createTestQueryClient()) {
  const { result } = renderHook(
    () => useProjectAssignmentPresenter({ kind: 'knowledgeBases', projectId: 1, featureEnabled }),
    { wrapper: createWrapper({}, client) },
  );
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useProjectAssignmentPresenter（knowledgeBases）', () => {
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
    const result = await renderKnowledgeBasesLoaded();

    expect(result.current.viewProps.items).toEqual([
      { id: 3, label: 'あいさつ集', checked: false },
      { id: 2, label: '古い規程（アーカイブ済み）', checked: true },
      { id: 1, label: '社内規程', checked: true },
    ]);
    expect(result.current.viewProps.notices).toEqual([]);
    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('RAG が無効なときは、注意を出す（設定はできる）', async () => {
    const result = await renderKnowledgeBasesLoaded(false);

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
    const result = await renderKnowledgeBasesLoaded(true, client);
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
    expect(result.current.viewProps.items.map((kb) => kb.id)).toEqual([3, 1]);
  });

  it('チェックを元に戻したら、保存できない', async () => {
    const result = await renderKnowledgeBasesLoaded();

    act(() => result.current.viewProps.onChange(3, true));
    act(() => result.current.viewProps.onChange(3, false));

    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('400 のときは API のメッセージを出し、ナレッジの一覧と割り当てを取り直す', async () => {
    vi.mocked(updateProjectKnowledgeBases).mockRejectedValue(
      new ApiError(400, 'x', { detail: 'アーカイブしたナレッジは割り当てられません：あいさつ集' }),
    );
    const result = await renderKnowledgeBasesLoaded();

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
    await waitFor(() => expect(result.current.viewProps.items.map((kb) => kb.id)).toEqual([2, 1]));
    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('409 のときも、ナレッジの一覧と割り当てを取り直す', async () => {
    vi.mocked(updateProjectKnowledgeBases).mockRejectedValue(
      new ApiError(409, 'x', { detail: 'ほかの変更と重なりました。もう一度保存してください' }),
    );
    const result = await renderKnowledgeBasesLoaded();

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
      () =>
        useProjectAssignmentPresenter({
          kind: 'knowledgeBases',
          projectId: 1,
          featureEnabled: true,
        }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(fetchProjectKnowledgeBases).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(result.current.viewProps.status).toEqual({ kind: 'loading' });
  });

  it('ナレッジが1つもないときは、空の並びを渡す', async () => {
    vi.mocked(fetchKnowledgeBases).mockResolvedValue([]);
    vi.mocked(fetchProjectKnowledgeBases).mockResolvedValue([]);

    const result = await renderKnowledgeBasesLoaded();

    expect(result.current.viewProps.items).toEqual([]);
  });
});

/** アーカイブしていない、割り当てていない画像ライブラリ */
const PHOTOS = { ...IMAGE_LIBRARY, id: 3, name: 'あいう写真', project_count: 0 };

async function renderImageLibrariesLoaded(featureEnabled = true, client = createTestQueryClient()) {
  const { result } = renderHook(
    () => useProjectAssignmentPresenter({ kind: 'imageLibraries', projectId: 1, featureEnabled }),
    { wrapper: createWrapper({}, client) },
  );
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useProjectAssignmentPresenter（imageLibraries）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchImageLibraries).mockResolvedValue([
      IMAGE_LIBRARY,
      ARCHIVED_IMAGE_LIBRARY,
      PHOTOS,
    ]);
    vi.mocked(fetchProjectImageLibraries).mockResolvedValue([
      projectImageLibrary(ARCHIVED_IMAGE_LIBRARY),
      projectImageLibrary(IMAGE_LIBRARY),
    ]);
  });

  it('画像ライブラリを名前の順に並べ、割り当てているものにチェックを付ける', async () => {
    const result = await renderImageLibrariesLoaded();

    expect(fetchProjectImageLibraries).toHaveBeenCalledWith(1);
    expect(result.current.viewProps.items).toEqual([
      { id: 3, label: 'あいう写真', checked: false },
      { id: 1, label: 'キャラクター資料', checked: true },
      { id: 2, label: '古い資料（アーカイブ済み）', checked: true },
    ]);
    expect(result.current.viewProps.notices).toEqual([]);
    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('画像検索が無効なプロジェクトでは、注意を出す（設定はできる）', async () => {
    const result = await renderImageLibrariesLoaded(false);
    expect(result.current.viewProps.notices).toEqual([
      '画像検索が無効のため、メンバーはこの画像ライブラリを使えません',
    ]);
  });

  it('変えたら保存でき、ID の小さい順に PUT し、一覧を取り直してプロジェクトの画面のキャッシュを消す', async () => {
    const client = createTestQueryClient();
    client.setQueryData(projectQueryKeys.detail(1), { id: 1 });
    client.setQueryData(adminQueryKeys.imageLibraries, []);
    vi.mocked(updateProjectImageLibraries).mockResolvedValue([
      projectImageLibrary(IMAGE_LIBRARY),
      projectImageLibrary(PHOTOS),
    ]);
    const result = await renderImageLibrariesLoaded(true, client);

    act(() => result.current.viewProps.onChange(3, true));
    act(() => result.current.viewProps.onChange(2, false));
    expect(result.current.viewProps.canSave).toBe(true);
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({ kind: 'success', text: '保存しました' }),
    );
    expect(updateProjectImageLibraries).toHaveBeenCalledWith(1, [1, 3]);
    expect(client.getQueryData(adminQueryKeys.projectImageLibraries(1))).toHaveLength(2);
    expect(client.getQueryData(projectQueryKeys.detail(1))).toBeUndefined();
    // 割り当てたプロジェクトの数が変わるため、画像ライブラリの一覧を取り直す
    await waitFor(() => expect(fetchImageLibraries).toHaveBeenCalledTimes(2));
    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('チェックを元に戻したら、保存できない', async () => {
    const result = await renderImageLibrariesLoaded();

    act(() => result.current.viewProps.onChange(3, true));
    act(() => result.current.viewProps.onChange(3, false));

    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('409 のときも、API のメッセージを出し、画像ライブラリの一覧と割り当てを取り直す', async () => {
    vi.mocked(updateProjectImageLibraries).mockRejectedValue(
      new ApiError(409, 'x', { detail: 'ほかの変更と重なりました。もう一度保存してください' }),
    );
    const result = await renderImageLibrariesLoaded();

    act(() => result.current.viewProps.onChange(3, true));
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({
        kind: 'error',
        text: 'ほかの変更と重なりました。もう一度保存してください',
      }),
    );
    await waitFor(() => expect(fetchImageLibraries).toHaveBeenCalledTimes(2));
    expect(fetchProjectImageLibraries).toHaveBeenCalledTimes(2);
  });

  it('画像ライブラリの一覧の取得中は、読み込み中と表示する', async () => {
    vi.mocked(fetchImageLibraries).mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(
      () =>
        useProjectAssignmentPresenter({
          kind: 'imageLibraries',
          projectId: 1,
          featureEnabled: true,
        }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(fetchProjectImageLibraries).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(result.current.viewProps.status).toEqual({ kind: 'loading' });
  });

  it('画像ライブラリが1つもないときは、空の並びを渡す', async () => {
    vi.mocked(fetchImageLibraries).mockResolvedValue([]);
    vi.mocked(fetchProjectImageLibraries).mockResolvedValue([]);

    const result = await renderImageLibrariesLoaded();

    expect(result.current.viewProps.items).toEqual([]);
  });

  it('400 のときは、API のメッセージを出し、一覧と割り当てを取り直す', async () => {
    vi.mocked(updateProjectImageLibraries).mockRejectedValue(
      new ApiError(400, 'x', {
        detail: 'アーカイブした画像ライブラリは割り当てられません：あいう写真',
      }),
    );
    const result = await renderImageLibrariesLoaded();

    act(() => result.current.viewProps.onChange(3, true));
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({
        kind: 'error',
        text: 'アーカイブした画像ライブラリは割り当てられません：あいう写真',
      }),
    );
    await waitFor(() => expect(fetchImageLibraries).toHaveBeenCalledTimes(2));
    expect(fetchProjectImageLibraries).toHaveBeenCalledTimes(2);
  });
});

describe('useProjectAssignmentPresenter（読み込めないとき）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchKnowledgeBases).mockResolvedValue([KNOWLEDGE_BASE]);
    vi.mocked(fetchProjectKnowledgeBases).mockResolvedValue([]);
    vi.mocked(fetchImageLibraries).mockResolvedValue([IMAGE_LIBRARY]);
    vi.mocked(fetchProjectImageLibraries).mockResolvedValue([]);
  });

  // kind ごとに、読み込めなかったときの文言を取り違えていないかを確かめる
  it.each([
    {
      kind: 'knowledgeBases' as const,
      fail: () => vi.mocked(fetchProjectKnowledgeBases).mockRejectedValue(new ApiError(500, 'x')),
      message: '利用できるナレッジを読み込めませんでした（500）',
    },
    {
      kind: 'knowledgeBases' as const,
      fail: () => vi.mocked(fetchKnowledgeBases).mockRejectedValue(new ApiError(500, 'x')),
      message: 'ナレッジの一覧を読み込めませんでした（500）',
    },
    {
      kind: 'imageLibraries' as const,
      fail: () => vi.mocked(fetchProjectImageLibraries).mockRejectedValue(new ApiError(500, 'x')),
      message: '利用できる画像ライブラリを読み込めませんでした（500）',
    },
    {
      kind: 'imageLibraries' as const,
      fail: () => vi.mocked(fetchImageLibraries).mockRejectedValue(new ApiError(500, 'x')),
      message: '画像ライブラリの一覧を読み込めませんでした（500）',
    },
  ])('$kind：$message と表示する', async ({ kind, fail, message }) => {
    fail();

    const { result } = renderHook(
      () => useProjectAssignmentPresenter({ kind, projectId: 1, featureEnabled: true }),
      { wrapper: createWrapper() },
    );

    await waitFor(() =>
      expect(result.current.viewProps.status).toEqual({ kind: 'error', message }),
    );
  });
});
