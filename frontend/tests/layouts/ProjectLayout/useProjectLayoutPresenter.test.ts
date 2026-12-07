import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useAuthenticatedUser } from '../../../src/contexts/AuthContext';
import { useProjectLayoutPresenter } from '../../../src/layouts/ProjectLayout/useProjectLayoutPresenter';
import { loadLastProjectId } from '../../../src/services/projects/lastProject';
import { fetchProject } from '../../../src/services/projects/projectsApi';
import { ADMIN_ME, MEMBER_ME, PROJECT_B, projectResponse } from '../../helpers/mockApi';
import { createWrapper } from '../../helpers/queryClient';

vi.mock('../../../src/services/projects/projectsApi', () => ({ fetchProject: vi.fn() }));
vi.mock('../../../src/contexts/AuthContext', () => ({ useAuthenticatedUser: vi.fn() }));

/** /projects/:projectId の画面として、指定したパスで Presenter を動かす */
function renderPresenter(path: string) {
  return renderHook(() => useProjectLayoutPresenter(), {
    wrapper: createWrapper({ pattern: '/projects/:projectId/*', path }),
  }).result;
}

describe('useProjectLayoutPresenter', () => {
  beforeEach(() => {
    vi.mocked(fetchProject).mockReset();
    // 一般ユーザー（管理者でない）としてログインしている
    vi.mocked(useAuthenticatedUser).mockReturnValue(MEMBER_ME);
  });

  it('取得中は loading、取得できたら有効な機能だけを左のメニューに渡し（一般ユーザーには「管理画面」を出さない）、最後に使ったプロジェクトとして保存する', async () => {
    vi.mocked(fetchProject).mockResolvedValue(projectResponse(PROJECT_B));

    const result = renderPresenter('/projects/2/images');

    expect(result.current.viewProps.status).toEqual({ kind: 'loading' });
    await waitFor(() => expect(result.current.viewProps.status).toBeNull());
    expect(fetchProject).toHaveBeenCalledWith(2);
    expect(result.current.project).toEqual(projectResponse(PROJECT_B));
    // B は画像生成・RAG が有効
    expect(result.current.viewProps.sidebarItems).toEqual([
      { to: '/projects/2/images', label: '画像生成', icon: 'brush' },
      { to: '/projects/2/rag', label: 'RAG', icon: 'menu_book' },
    ]);
    expect(loadLastProjectId()).toBe(2);
  });

  it('404 のときは notFound で、保存しない', async () => {
    vi.mocked(fetchProject).mockRejectedValue(new ApiError(404, 'x'));

    const result = renderPresenter('/projects/9');

    await waitFor(() => expect(result.current.viewProps.status).toEqual({ kind: 'notFound' }));
    expect(result.current.viewProps.sidebarItems).toEqual([]);
    expect(loadLastProjectId()).toBeNull();
  });

  it('ID の形が正しくないときは、API を呼ばずに notFound', () => {
    const result = renderPresenter('/projects/abc');

    expect(result.current.viewProps.status).toEqual({ kind: 'notFound' });
    expect(fetchProject).not.toHaveBeenCalled();
  });

  it('そのほかのエラーはメッセージを渡し、「再読み込み」で取り直す', async () => {
    vi.mocked(fetchProject).mockRejectedValueOnce(new ApiError(500, 'x'));

    const result = renderPresenter('/projects/2');

    await waitFor(() =>
      expect(result.current.viewProps.status).toEqual({
        kind: 'error',
        message: 'プロジェクトを読み込めませんでした（500）',
      }),
    );

    vi.mocked(fetchProject).mockResolvedValue(projectResponse(PROJECT_B));
    act(() => result.current.viewProps.onReload());

    await waitFor(() => expect(result.current.viewProps.status).toBeNull());
    expect(fetchProject).toHaveBeenCalledTimes(2);
  });

  it('チャットの画面で、チャットが有効なときだけ、右のカラムに会話の一覧を出す', async () => {
    const chatEnabled = {
      ...projectResponse(PROJECT_B),
      features: {
        chat: true,
        image: true,
        rag: true,
        image_search: false,
        model3d: false,
        sound: false,
        voice: false,
      },
    };
    vi.mocked(fetchProject).mockResolvedValue(chatEnabled);

    const chat = renderPresenter('/projects/2/chat/10');
    await waitFor(() => expect(chat.current.project).not.toBeNull());
    expect(chat.current.conversationListKind).toBe('chat');

    const images = renderPresenter('/projects/2/images');
    await waitFor(() => expect(images.current.project).not.toBeNull());
    expect(images.current.conversationListKind).toBeNull();

    // チャットが無効なプロジェクト（B）
    vi.mocked(fetchProject).mockResolvedValue(projectResponse(PROJECT_B));
    const disabled = renderPresenter('/projects/2/chat');
    await waitFor(() => expect(disabled.current.project).not.toBeNull());
    expect(disabled.current.conversationListKind).toBeNull();
  });

  it('RAG の画面で、RAG が有効なときだけ、右のカラムに RAG の会話の一覧を出す', async () => {
    // プロジェクト B は RAG が有効
    vi.mocked(fetchProject).mockResolvedValue(projectResponse(PROJECT_B));
    const rag = renderPresenter('/projects/2/rag/20');
    await waitFor(() => expect(rag.current.project).not.toBeNull());
    expect(rag.current.conversationListKind).toBe('rag');

    vi.mocked(fetchProject).mockResolvedValue({
      ...projectResponse(PROJECT_B),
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
    const disabled = renderPresenter('/projects/2/rag');
    await waitFor(() => expect(disabled.current.project).not.toBeNull());
    expect(disabled.current.conversationListKind).toBeNull();
  });

  it('接続できないときは、その旨を渡す', async () => {
    vi.mocked(fetchProject).mockRejectedValue(new TypeError('Failed to fetch'));

    const result = renderPresenter('/projects/2');

    await waitFor(() =>
      expect(result.current.viewProps.status).toEqual({
        kind: 'error',
        message: 'プロジェクトを読み込めませんでした（サーバーに接続できませんでした）',
      }),
    );
  });

  describe('左のメニューの項目（17_screen_layout.md の「3.」）', () => {
    const ALL_FEATURES = {
      chat: true,
      image: true,
      rag: true,
      image_search: true,
      model3d: true,
      sound: true,
      voice: true,
    };

    it('画像検索が有効なときだけ、画像検索のすぐあとに「画像ライブラリ」を出す（3D モデルはその後ろ、効果音・ボイスはさらにその後ろ）', async () => {
      vi.mocked(fetchProject).mockResolvedValue({
        ...projectResponse(PROJECT_B),
        features: ALL_FEATURES,
      });

      const result = renderPresenter('/projects/2/image-search');

      await waitFor(() => expect(result.current.project).not.toBeNull());
      expect(result.current.viewProps.sidebarItems).toEqual([
        { to: '/projects/2/chat', label: 'チャット', icon: 'chat' },
        { to: '/projects/2/images', label: '画像生成', icon: 'brush' },
        { to: '/projects/2/rag', label: 'RAG', icon: 'menu_book' },
        { to: '/projects/2/image-search', label: '画像検索', icon: 'image_search' },
        { to: '/projects/2/image-libraries', label: '画像ライブラリ', icon: 'photo_library' },
        { to: '/projects/2/model3d', label: '3D モデル', icon: 'view_in_ar' },
        { to: '/projects/2/sound', label: '効果音', icon: 'graphic_eq' },
        { to: '/projects/2/voice', label: 'ボイス', icon: 'record_voice_over' },
      ]);
    });

    it('管理者には、最後に区切りの線と「管理画面」を出す', async () => {
      vi.mocked(useAuthenticatedUser).mockReturnValue(ADMIN_ME);
      vi.mocked(fetchProject).mockResolvedValue(projectResponse(PROJECT_B));

      const result = renderPresenter('/projects/2/images');

      await waitFor(() => expect(result.current.project).not.toBeNull());
      expect(result.current.viewProps.sidebarItems).toEqual([
        { to: '/projects/2/images', label: '画像生成', icon: 'brush' },
        { to: '/projects/2/rag', label: 'RAG', icon: 'menu_book' },
        { to: '/admin', label: '管理画面', separatorBefore: true, icon: 'admin_panel_settings' },
      ]);
    });

    it('有効な機能が1つもないプロジェクトでも、管理者には「管理画面」を出す', async () => {
      vi.mocked(useAuthenticatedUser).mockReturnValue(ADMIN_ME);
      vi.mocked(fetchProject).mockResolvedValue({
        ...projectResponse(PROJECT_B),
        features: {
          chat: false,
          image: false,
          rag: false,
          image_search: false,
          model3d: false,
          sound: false,
          voice: false,
        },
      });

      const result = renderPresenter('/projects/2');

      await waitFor(() => expect(result.current.project).not.toBeNull());
      expect(result.current.viewProps.sidebarItems).toEqual([
        { to: '/admin', label: '管理画面', separatorBefore: true, icon: 'admin_panel_settings' },
      ]);
    });

    it('取得中・エラーのときは機能の項目を出さず、管理者には「管理画面」だけを出す', async () => {
      vi.mocked(useAuthenticatedUser).mockReturnValue(ADMIN_ME);
      vi.mocked(fetchProject).mockRejectedValue(new ApiError(500, 'x'));

      const result = renderPresenter('/projects/2/chat');

      expect(result.current.viewProps.status).toEqual({ kind: 'loading' });
      expect(result.current.viewProps.sidebarItems).toEqual([
        { to: '/admin', label: '管理画面', separatorBefore: true, icon: 'admin_panel_settings' },
      ]);
      await waitFor(() => expect(result.current.viewProps.status?.kind).toBe('error'));
      expect(result.current.viewProps.sidebarItems).toEqual([
        { to: '/admin', label: '管理画面', separatorBefore: true, icon: 'admin_panel_settings' },
      ]);
    });

    it('一般ユーザーには、取得中・エラーのとき項目を出さない', async () => {
      vi.mocked(fetchProject).mockRejectedValue(new ApiError(404, 'x'));

      const result = renderPresenter('/projects/2/chat');

      expect(result.current.viewProps.sidebarItems).toEqual([]);
      await waitFor(() => expect(result.current.viewProps.status).toEqual({ kind: 'notFound' }));
      expect(result.current.viewProps.sidebarItems).toEqual([]);
    });
  });
});
