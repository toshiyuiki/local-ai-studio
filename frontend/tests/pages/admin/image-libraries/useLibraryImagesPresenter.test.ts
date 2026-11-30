import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useLibraryImagesPresenter } from '../../../../src/pages/admin/image-libraries/useLibraryImagesPresenter';
import {
  deleteLibraryImage,
  fetchLibraryImages,
  retryLibraryImage,
} from '../../../../src/services/admin/imageLibrariesApi';
import { adminQueryKeys } from '../../../../src/services/admin/queryKeys';
import { IMAGE_LIBRARY, LIBRARY_IMAGE_READY, libraryImage } from '../../../helpers/adminFixtures';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/imageLibrariesApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/services/admin/imageLibrariesApi')>()),
  fetchLibraryImages: vi.fn(),
  deleteLibraryImage: vi.fn(),
  retryLibraryImage: vi.fn(),
}));

const ERROR_IMAGE = libraryImage({
  id: 8,
  name: 'broken.png',
  status: 'error',
  width: null,
  height: null,
  error_message: '画像として読み込めませんでした',
});

async function renderLoaded(client = createTestQueryClient()) {
  const { result } = renderHook(() => useLibraryImagesPresenter({ libraryId: 1 }), {
    wrapper: createWrapper({}, client),
  });
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useLibraryImagesPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchLibraryImages).mockResolvedValue([LIBRARY_IMAGE_READY, ERROR_IMAGE]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('画像の一覧と件数を渡す', async () => {
    const result = await renderLoaded();

    expect(fetchLibraryImages).toHaveBeenCalledWith(1);
    expect(result.current.viewProps.summary).toBe('2 枚（待機中 0・処理中 0・エラー 1）');
    expect(
      result.current.viewProps.items.map((item) => [item.name, item.statusText, item.canRetry]),
    ).toEqual([
      ['chara_01.png', null, false],
      ['broken.png', 'エラー', true],
    ]);
    expect(result.current.uploadDialog).toBeNull();
  });

  describe('取り直し', () => {
    it('待機中・処理中の画像がある間は 3 秒ごとに取り直し、すべて終わったら止める', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.mocked(fetchLibraryImages)
        .mockResolvedValueOnce([libraryImage({ status: 'pending', width: null, height: null })])
        .mockResolvedValueOnce([libraryImage({ status: 'processing', width: null, height: null })])
        .mockResolvedValue([LIBRARY_IMAGE_READY]);
      const result = await renderLoaded();
      expect(result.current.viewProps.items[0].statusText).toBe('待機中');

      await act(() => vi.advanceTimersByTimeAsync(3000));
      await waitFor(() => expect(result.current.viewProps.items[0].statusText).toBe('処理中'));
      await act(() => vi.advanceTimersByTimeAsync(3000));
      await waitFor(() => expect(result.current.viewProps.items[0].statusText).toBeNull());
      expect(fetchLibraryImages).toHaveBeenCalledTimes(3);

      await act(() => vi.advanceTimersByTimeAsync(9000));
      expect(fetchLibraryImages).toHaveBeenCalledTimes(3);
    });

    it('すべて終わっている（完了・エラー）ときは取り直さない', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      await renderLoaded();

      await act(() => vi.advanceTimersByTimeAsync(9000));

      expect(fetchLibraryImages).toHaveBeenCalledTimes(1);
    });
  });

  describe('画像の追加', () => {
    it('「画像を追加」でダイアログを開き、登録できるたびに画像ライブラリの情報を取り直す', async () => {
      const client = createTestQueryClient();
      client.setQueryData(adminQueryKeys.imageLibrary(1), IMAGE_LIBRARY);
      const result = await renderLoaded(client);

      act(() => result.current.viewProps.onAdd());
      expect(result.current.uploadDialog).toMatchObject({ libraryId: 1 });

      act(() => result.current.uploadDialog?.onUploaded());
      expect(client.getQueryState(adminQueryKeys.imageLibrary(1))?.isInvalidated).toBe(true);
    });

    it('失敗なく送り終えたら、ダイアログを閉じて登録した枚数を出す', async () => {
      const result = await renderLoaded();

      act(() => result.current.viewProps.onAdd());
      act(() => result.current.uploadDialog?.onFinished(3));

      expect(result.current.uploadDialog).toBeNull();
      expect(result.current.viewProps.message).toEqual({
        kind: 'success',
        text: '3 枚を登録しました',
      });
    });

    it('閉じたらダイアログを消す', async () => {
      const result = await renderLoaded();

      act(() => result.current.viewProps.onAdd());
      act(() => result.current.uploadDialog?.onClose());

      expect(result.current.uploadDialog).toBeNull();
    });
  });

  describe('元の画像', () => {
    it('サムネイルを押したら、元の画像のダイアログを出す', async () => {
      const result = await renderLoaded();

      act(() => result.current.viewProps.onPreview(7));
      expect(result.current.viewProps.preview).toMatchObject({
        name: 'chara_01.png',
        src: '/api/admin/image-libraries/1/images/7/original',
      });

      act(() => result.current.viewProps.preview?.onClose());
      expect(result.current.viewProps.preview).toBeNull();
    });
  });

  describe('削除', () => {
    it('確認のダイアログを出してから DELETE し、画像ライブラリの情報を取り直す', async () => {
      const client = createTestQueryClient();
      client.setQueryData(adminQueryKeys.imageLibrary(1), IMAGE_LIBRARY);
      vi.mocked(deleteLibraryImage).mockResolvedValue(undefined);
      const result = await renderLoaded(client);

      act(() => result.current.viewProps.onDelete(7));
      expect(result.current.viewProps.confirm).toMatchObject({
        title: '画像を削除する',
        message: '「chara_01.png」を削除します',
        confirmLabel: '削除する',
      });
      expect(deleteLibraryImage).not.toHaveBeenCalled();
      vi.mocked(fetchLibraryImages).mockResolvedValue([ERROR_IMAGE]);
      act(() => result.current.viewProps.confirm?.onConfirm());

      await waitFor(() => expect(result.current.viewProps.confirm).toBeNull());
      expect(deleteLibraryImage).toHaveBeenCalledWith(1, 7);
      expect(result.current.viewProps.message).toEqual({
        kind: 'success',
        text: '「chara_01.png」を削除しました',
      });
      await waitFor(() => expect(result.current.viewProps.items).toHaveLength(1));
      expect(client.getQueryState(adminQueryKeys.imageLibrary(1))?.isInvalidated).toBe(true);
    });

    it('キャンセルしたら削除しない', async () => {
      const result = await renderLoaded();

      act(() => result.current.viewProps.onDelete(7));
      act(() => result.current.viewProps.confirm?.onCancel());

      expect(result.current.viewProps.confirm).toBeNull();
      expect(deleteLibraryImage).not.toHaveBeenCalled();
    });

    it('失敗したら API のメッセージを出し、一覧を取り直す', async () => {
      vi.mocked(deleteLibraryImage).mockRejectedValue(
        new ApiError(404, 'x', { detail: '画像が見つかりません' }),
      );
      const result = await renderLoaded();

      act(() => result.current.viewProps.onDelete(7));
      act(() => result.current.viewProps.confirm?.onConfirm());

      await waitFor(() =>
        expect(result.current.viewProps.message).toEqual({
          kind: 'error',
          text: '画像が見つかりません',
        }),
      );
      await waitFor(() => expect(fetchLibraryImages).toHaveBeenCalledTimes(2));
    });
  });

  describe('やり直し', () => {
    it('POST .../retry を呼び、一覧を取り直す', async () => {
      vi.mocked(retryLibraryImage).mockResolvedValue({ ...ERROR_IMAGE, status: 'pending' });
      const result = await renderLoaded();
      vi.mocked(fetchLibraryImages).mockResolvedValue([
        LIBRARY_IMAGE_READY,
        { ...ERROR_IMAGE, status: 'pending', error_message: null },
      ]);

      act(() => result.current.viewProps.onRetry(8));

      await waitFor(() => expect(result.current.viewProps.items[1].statusText).toBe('待機中'));
      expect(retryLibraryImage).toHaveBeenCalledWith(1, 8);
      expect(result.current.viewProps.message).toBeNull();
    });

    it('409 のときは、API のメッセージを出し、一覧を取り直す', async () => {
      vi.mocked(retryLibraryImage).mockRejectedValue(
        new ApiError(409, 'x', { detail: 'エラーになった画像だけやり直せます' }),
      );
      const result = await renderLoaded();

      act(() => result.current.viewProps.onRetry(8));

      await waitFor(() =>
        expect(result.current.viewProps.message).toEqual({
          kind: 'error',
          text: 'エラーになった画像だけやり直せます',
        }),
      );
      await waitFor(() => expect(fetchLibraryImages).toHaveBeenCalledTimes(2));
    });
  });
});
