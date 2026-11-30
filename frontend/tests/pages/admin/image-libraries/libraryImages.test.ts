import { describe, expect, it } from 'vitest';
import {
  deleteLibraryImageConfirmMessage,
  formatImageBytes,
  hasInProgressImages,
  LIBRARY_IMAGES_POLL_INTERVAL_MS,
  libraryImagesSummaryText,
  toLibraryImageItem,
} from '../../../../src/pages/admin/image-libraries/libraryImages';
import { LIBRARY_IMAGE_READY, libraryImage } from '../../../helpers/adminFixtures';

describe('libraryImages', () => {
  it('完了の画像：サムネイルを出し、「1200×1600・512KB」の形で大きさを出す。状態は出さない', () => {
    expect(toLibraryImageItem(1, LIBRARY_IMAGE_READY)).toEqual({
      id: 7,
      name: 'chara_01.png',
      sizeText: '1200×1600・512KB',
      statusText: null,
      statusTone: null,
      errorMessage: null,
      thumbnailUrl: '/api/admin/image-libraries/1/images/7/thumbnail',
      originalUrl: '/api/admin/image-libraries/1/images/7/original',
      canRetry: false,
    });
  });

  it('待機中・処理中の画像：サムネイルを出さず、状態の文字と大きさだけを出す', () => {
    const pending = toLibraryImageItem(
      1,
      libraryImage({ status: 'pending', width: null, height: null }),
    );
    expect(pending).toMatchObject({
      sizeText: '512KB',
      statusText: '待機中',
      thumbnailUrl: null,
      canRetry: false,
    });
    expect(
      toLibraryImageItem(1, libraryImage({ status: 'processing', width: null, height: null }))
        .statusText,
    ).toBe('処理中');
  });

  it('エラーの画像：エラーの理由を出し、やり直せる', () => {
    const item = toLibraryImageItem(
      1,
      libraryImage({
        status: 'error',
        width: null,
        height: null,
        error_message: '画像として読み込めませんでした',
      }),
    );
    expect(item).toMatchObject({
      statusText: 'エラー',
      errorMessage: '画像として読み込めませんでした',
      thumbnailUrl: null,
      canRetry: true,
    });
  });

  it('状態の文字の色：待機中・処理中は warning、エラーは danger、完了は文字を出さないので null', () => {
    const tone = (status: 'pending' | 'processing' | 'ready' | 'error') =>
      toLibraryImageItem(1, libraryImage({ status })).statusTone;
    expect(tone('pending')).toBe('warning');
    expect(tone('processing')).toBe('warning');
    expect(tone('error')).toBe('danger');
    expect(tone('ready')).toBeNull();
  });

  it('大きさは KB（1024 バイト）で四捨五入し、3桁ごとに区切る', () => {
    expect(formatImageBytes(524288)).toBe('512KB');
    expect(formatImageBytes(100)).toBe('1KB');
    expect(formatImageBytes(0)).toBe('0KB');
    expect(formatImageBytes(10 * 1024 * 1024)).toBe('10,240KB');
  });

  it('件数：「24 枚（待機中 3・処理中 1・エラー 0）」の形', () => {
    const images = [
      LIBRARY_IMAGE_READY,
      libraryImage({ id: 8, status: 'pending' }),
      libraryImage({ id: 9, status: 'pending' }),
      libraryImage({ id: 10, status: 'processing' }),
      libraryImage({ id: 11, status: 'error' }),
    ];
    expect(libraryImagesSummaryText(images)).toBe('5 枚（待機中 2・処理中 1・エラー 1）');
    expect(libraryImagesSummaryText([])).toBe('0 枚（待機中 0・処理中 0・エラー 0）');
  });

  it('待機中・処理中の画像があるときだけ、3 秒ごとに取り直す', () => {
    expect(LIBRARY_IMAGES_POLL_INTERVAL_MS).toBe(3000);
    expect(hasInProgressImages(undefined)).toBe(false);
    expect(hasInProgressImages([LIBRARY_IMAGE_READY, libraryImage({ status: 'error' })])).toBe(
      false,
    );
    expect(hasInProgressImages([libraryImage({ status: 'pending' })])).toBe(true);
    expect(hasInProgressImages([libraryImage({ status: 'processing' })])).toBe(true);
  });

  it('削除の確認の文言', () => {
    expect(deleteLibraryImageConfirmMessage('chara_01.png')).toBe('「chara_01.png」を削除します');
  });
});
