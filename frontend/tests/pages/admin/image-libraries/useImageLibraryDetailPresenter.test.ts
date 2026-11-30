import { act, renderHook, waitFor } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useImageLibraryDetailPresenter } from '../../../../src/pages/admin/image-libraries/useImageLibraryDetailPresenter';
import {
  fetchImageLibrary,
  updateImageLibrary,
} from '../../../../src/services/admin/imageLibrariesApi';
import { adminQueryKeys } from '../../../../src/services/admin/queryKeys';
import { projectQueryKeys } from '../../../../src/services/projects/queryKeys';
import { IMAGE_LIBRARY } from '../../../helpers/adminFixtures';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/imageLibrariesApi', () => ({
  fetchImageLibrary: vi.fn(),
  updateImageLibrary: vi.fn(),
}));

function renderPresenter(path = '/admin/image-libraries/1', client = createTestQueryClient()) {
  return renderHook(() => useImageLibraryDetailPresenter(), {
    wrapper: createWrapper({ pattern: '/admin/image-libraries/:libraryId', path }, client),
  });
}

/** 画像ライブラリを読み込むのを待つ */
async function renderLoaded(client: QueryClient = createTestQueryClient()) {
  const { result } = renderPresenter('/admin/image-libraries/1', client);
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useImageLibraryDetailPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchImageLibrary).mockResolvedValue(IMAGE_LIBRARY);
  });

  it('読み込んだ画像ライブラリを基本の情報に入れ、画像の区画に ID を渡す', async () => {
    const result = await renderLoaded();

    expect(fetchImageLibrary).toHaveBeenCalledWith(1);
    expect(result.current.viewProps.basic).toMatchObject({
      name: 'キャラクター資料',
      description: '公開済みのキャラクターのイラスト',
      canSave: false,
    });
    expect(result.current.viewProps.archive?.archived).toBe(false);
    expect(result.current.images).toEqual({ libraryId: 1 });
  });

  it('アドレスの ID が数でなければ、取得せずに「見つからない」とする', () => {
    const { result } = renderPresenter('/admin/image-libraries/abc');

    expect(result.current.viewProps.status).toEqual({ kind: 'notFound' });
    expect(result.current.images).toBeNull();
    expect(fetchImageLibrary).not.toHaveBeenCalled();
  });

  it('404 のときは「見つからない」とする', async () => {
    vi.mocked(fetchImageLibrary).mockRejectedValue(new ApiError(404, 'x'));
    const { result } = renderPresenter();

    await waitFor(() => expect(result.current.viewProps.status).toEqual({ kind: 'notFound' }));
  });

  it('変えた項目だけを PATCH で送り、プロジェクトの画面のキャッシュを消す', async () => {
    const client = createTestQueryClient();
    client.setQueryData(projectQueryKeys.detail(1), { id: 1 });
    const updated = { ...IMAGE_LIBRARY, name: '新しい名前' };
    vi.mocked(updateImageLibrary).mockResolvedValue(updated);
    const result = await renderLoaded(client);

    act(() => result.current.viewProps.basic?.onNameChange('新しい名前'));
    expect(result.current.viewProps.basic?.canSave).toBe(true);
    act(() => result.current.viewProps.basic?.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.basic?.message).toEqual({
        kind: 'success',
        text: '保存しました',
      }),
    );
    expect(updateImageLibrary).toHaveBeenCalledWith(1, { name: '新しい名前' });
    expect(client.getQueryData(adminQueryKeys.imageLibrary(1))).toEqual(updated);
    expect(client.getQueryData(projectQueryKeys.detail(1))).toBeUndefined();
  });

  it('名称が空なら送らずにエラーを出す', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.basic?.onNameChange(''));
    act(() => result.current.viewProps.basic?.onSave());

    expect(result.current.viewProps.basic?.fieldErrors.name).toBe('名称を入力してください');
    expect(updateImageLibrary).not.toHaveBeenCalled();
  });

  it('409 のときは API のメッセージを出す', async () => {
    vi.mocked(updateImageLibrary).mockRejectedValue(
      new ApiError(409, 'x', { detail: 'この画像ライブラリ名はすでに使われています' }),
    );
    const result = await renderLoaded();

    act(() => result.current.viewProps.basic?.onNameChange('重複'));
    act(() => result.current.viewProps.basic?.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.basic?.message).toEqual({
        kind: 'error',
        text: 'この画像ライブラリ名はすでに使われています',
      }),
    );
  });

  it('アーカイブは確認のダイアログを出してから送る。解除はそのまま送る', async () => {
    vi.mocked(updateImageLibrary).mockResolvedValue({ ...IMAGE_LIBRARY, is_archived: true });
    const result = await renderLoaded();

    act(() => result.current.viewProps.archive?.onArchive());
    expect(result.current.viewProps.confirm).toMatchObject({
      title: '画像ライブラリをアーカイブする',
      message: 'この画像ライブラリは画像検索で使えなくなります。画像は残り、解除すれば元に戻ります',
      confirmLabel: 'アーカイブする',
    });
    act(() => result.current.viewProps.confirm?.onConfirm());

    await waitFor(() => expect(result.current.viewProps.confirm).toBeNull());
    expect(updateImageLibrary).toHaveBeenCalledWith(1, { is_archived: true });
    expect(result.current.viewProps.archive).toMatchObject({
      archived: true,
      message: { kind: 'success', text: 'アーカイブしました' },
    });

    vi.mocked(updateImageLibrary).mockResolvedValue(IMAGE_LIBRARY);
    act(() => result.current.viewProps.archive?.onUnarchive());
    await waitFor(() =>
      expect(result.current.viewProps.archive?.message).toEqual({
        kind: 'success',
        text: 'アーカイブを解除しました',
      }),
    );
    expect(updateImageLibrary).toHaveBeenLastCalledWith(1, { is_archived: false });
  });
});
