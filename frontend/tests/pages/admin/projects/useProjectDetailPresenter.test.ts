import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useAuth } from '../../../../src/contexts/AuthContext';
import { useProjectDetailPresenter } from '../../../../src/pages/admin/projects/useProjectDetailPresenter';
import {
  fetchAdminProject,
  fetchMembers,
  removeMember,
  updateProject,
} from '../../../../src/services/admin/projectsApi';
import { ADMIN_PROJECT, MEMBER } from '../../../helpers/adminFixtures';
import { ADMIN_ME } from '../../../helpers/mockApi';
import { authValue } from '../../../helpers/mockAuth';
import type { QueryClient } from '@tanstack/react-query';
import { projectQueryKeys } from '../../../../src/services/projects/queryKeys';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/projectsApi', () => ({
  fetchAdminProject: vi.fn(),
  fetchMembers: vi.fn(),
  removeMember: vi.fn(),
  updateProject: vi.fn(),
}));
vi.mock('../../../../src/contexts/AuthContext', () => ({ useAuth: vi.fn() }));

const auth = authValue({ status: 'authenticated', ...ADMIN_ME });

/** /admin/projects/:projectId の画面として Presenter を動かし、メンバーまで読み込むのを待つ */
async function renderLoaded(client: QueryClient = createTestQueryClient()) {
  const { result } = renderHook(() => useProjectDetailPresenter(), {
    wrapper: createWrapper(
      { pattern: '/admin/projects/:projectId', path: '/admin/projects/1' },
      client,
    ),
  });
  await waitFor(() => expect(result.current.viewProps.members?.status).toBeNull());
  return result;
}

type Result = Awaited<ReturnType<typeof renderLoaded>>;

function basic(result: Result) {
  const value = result.current.viewProps.basic;
  if (!value) throw new Error('基本の情報がありません');
  return value;
}

describe('useProjectDetailPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue(auth);
    vi.mocked(fetchAdminProject).mockResolvedValue(ADMIN_PROJECT);
    vi.mocked(fetchMembers).mockResolvedValue([MEMBER]);
  });

  it('プロジェクトの情報とメンバーを渡す', async () => {
    const result = await renderLoaded();

    expect(basic(result)).toMatchObject({
      name: 'サンプルプロジェクト',
      description: '説明',
      canSave: false,
    });
    expect(basic(result).features.map((f) => f.checked)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(result.current.viewProps.archive?.archived).toBe(false);
    expect(result.current.viewProps.members?.rows).toEqual([
      expect.objectContaining({ userId: 2, displayName: '山田', loginId: 'yamada', role: '一般' }),
    ]);
  });

  it('存在しないプロジェクト（404）は notFound', async () => {
    vi.mocked(fetchAdminProject).mockRejectedValue(new ApiError(404, 'x'));
    const { result } = renderHook(() => useProjectDetailPresenter(), {
      wrapper: createWrapper({ pattern: '/admin/projects/:projectId', path: '/admin/projects/9' }),
    });

    await waitFor(() => expect(result.current.viewProps.status).toEqual({ kind: 'notFound' }));
    expect(fetchMembers).not.toHaveBeenCalled();
  });

  it('変えた項目（機能は変えた機能だけ）を PATCH で送り、自分の情報を取り直す', async () => {
    vi.mocked(updateProject).mockResolvedValue({
      ...ADMIN_PROJECT,
      features: {
        chat: true,
        image: true,
        rag: false,
        image_search: false,
        model3d: false,
        sound: false,
        voice: false,
      },
    });
    const result = await renderLoaded();

    act(() => basic(result).onFeatureChange('image', true));
    act(() => basic(result).onSave());

    await waitFor(() =>
      expect(basic(result).message).toEqual({ kind: 'success', text: '保存しました' }),
    );
    expect(updateProject).toHaveBeenCalledWith(1, { features: { image: true } });
    expect(auth.refreshMe).toHaveBeenCalled();
  });

  it('変更したら、プロジェクトの画面のキャッシュ（GET /api/projects/{id}）を消す', async () => {
    vi.mocked(updateProject).mockResolvedValue({ ...ADMIN_PROJECT, name: '新しい名前' });
    const client = createTestQueryClient();
    client.setQueryData(projectQueryKeys.detail(1), { id: 1 });
    const result = await renderLoaded(client);

    act(() => basic(result).onNameChange('新しい名前'));
    act(() => basic(result).onSave());

    await waitFor(() =>
      expect(basic(result).message).toEqual({ kind: 'success', text: '保存しました' }),
    );
    expect(client.getQueryData(projectQueryKeys.detail(1))).toBeUndefined();
  });

  it('名称が空のときは、送らずに入力欄のエラーを渡す', async () => {
    const result = await renderLoaded();

    act(() => basic(result).onNameChange(''));
    act(() => basic(result).onSave());

    expect(basic(result).fieldErrors.name).toBe('名称を入力してください');
    expect(updateProject).not.toHaveBeenCalled();
  });

  it('アーカイブは確認してから送る。アーカイブを解除はそのまま送る', async () => {
    vi.mocked(updateProject).mockResolvedValueOnce({ ...ADMIN_PROJECT, is_archived: true });
    const result = await renderLoaded();
    // 変更のあとに取り直すと、サーバーは変更後の値を返す
    vi.mocked(fetchAdminProject).mockResolvedValue({ ...ADMIN_PROJECT, is_archived: true });

    act(() => result.current.viewProps.archive?.onArchive());
    expect(updateProject).not.toHaveBeenCalled();
    expect(result.current.viewProps.confirm?.message).toBe(
      'メンバーはこのプロジェクトを使えなくなります。データは残り、解除すれば元に戻ります',
    );
    act(() => result.current.viewProps.confirm?.onConfirm());

    await waitFor(() => expect(result.current.viewProps.archive?.archived).toBe(true));
    expect(updateProject).toHaveBeenCalledWith(1, { is_archived: true });
    expect(result.current.viewProps.confirm).toBeNull();

    vi.mocked(updateProject).mockResolvedValueOnce(ADMIN_PROJECT);
    vi.mocked(fetchAdminProject).mockResolvedValue(ADMIN_PROJECT);
    act(() => result.current.viewProps.archive?.onUnarchive());

    await waitFor(() => expect(result.current.viewProps.archive?.archived).toBe(false));
    expect(updateProject).toHaveBeenLastCalledWith(1, { is_archived: false });
  });

  it('「外す」は確認してから DELETE を呼び、自分の情報を取り直す', async () => {
    vi.mocked(removeMember).mockResolvedValue(undefined);
    const result = await renderLoaded();

    act(() => result.current.viewProps.members?.onRemove(2));
    expect(result.current.viewProps.confirm?.message).toBe(
      '山田さんをメンバーから外します。チャット履歴などのデータは残ります',
    );
    act(() => result.current.viewProps.confirm?.onConfirm());

    await waitFor(() =>
      expect(result.current.viewProps.members?.message).toEqual({
        kind: 'success',
        text: 'メンバーから外しました',
      }),
    );
    expect(removeMember).toHaveBeenCalledWith(1, 2);
    expect(auth.refreshMe).toHaveBeenCalled();
  });

  it('「メンバーを追加」でダイアログを開き、今のメンバーを選択肢から除くために渡す', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.members?.onAdd());

    expect(result.current.memberDialog).toMatchObject({ projectId: 1, memberUserIds: [2] });
    act(() =>
      result.current.memberDialog?.onAdded({ ...MEMBER, user_id: 5, display_name: '佐藤' }),
    );
    expect(result.current.memberDialog).toBeNull();
    expect(result.current.viewProps.members?.message).toEqual({
      kind: 'success',
      text: '佐藤さんを追加しました',
    });
  });
});

describe('useProjectDetailPresenter の区画に渡す値', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue(auth);
    vi.mocked(fetchMembers).mockResolvedValue([]);
  });

  it('「利用できる LLM」「利用できるナレッジ」の区画に、プロジェクトの ID と機能の有効・無効を渡す', async () => {
    vi.mocked(fetchAdminProject).mockResolvedValue({
      ...ADMIN_PROJECT,
      features: {
        chat: false,
        image: false,
        rag: true,
        image_search: false,
        model3d: false,
        sound: false,
        voice: false,
      },
    });

    const result = await renderLoaded();

    expect(result.current.llmModels).toEqual({
      projectId: 1,
      chatEnabled: false,
      ragEnabled: true,
    });
    expect(result.current.knowledgeBases).toEqual({ projectId: 1, ragEnabled: true });
  });

  it('「利用できる画像ライブラリ」の区画に、プロジェクトの ID と画像検索の有効・無効を渡す', async () => {
    vi.mocked(fetchAdminProject).mockResolvedValue({
      ...ADMIN_PROJECT,
      features: {
        chat: false,
        image: false,
        rag: false,
        image_search: true,
        model3d: false,
        sound: false,
        voice: false,
      },
    });

    const result = await renderLoaded();

    expect(result.current.imageLibraries).toEqual({ projectId: 1, imageSearchEnabled: true });
  });
});
