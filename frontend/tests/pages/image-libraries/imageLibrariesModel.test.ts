import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  LIBRARY_UNAVAILABLE_MESSAGE,
  imageSizeText,
  imagesCountText,
  libraryDescription,
  shouldRefetchProject,
  toProjectLibraryImageItem,
  toLibraryImagesLoadStatus,
} from '../../../src/pages/image-libraries/imageLibrariesModel';
import { projectLibraryImage } from '../../helpers/imageSearchFixtures';

const LIB_A = { id: 1, name: '試しの画像', description: '' };
const LIB_B = { id: 2, name: '社内の資料', description: '説明' };

/** 読み込めた状態 */
const LOADED = { isPending: false, isError: false, isFetching: false, error: null };

function failed(error: unknown, isFetching = false) {
  return { isPending: false, isError: true, isFetching, error };
}

describe('pages/image-libraries/imageLibrariesModel', () => {
  it('説明は、空・空白だけなら null', () => {
    expect(libraryDescription(LIB_B)).toBe('説明');
    expect(libraryDescription(LIB_A)).toBeNull();
    expect(libraryDescription({ ...LIB_A, description: '  ' })).toBeNull();
  });

  it('件数・大きさの表示', () => {
    expect(imagesCountText(45)).toBe('45 枚');
    expect(imagesCountText(1000)).toBe('1,000 枚');
    expect(imageSizeText({ width: 1200, height: 1600 })).toBe('1200×1600');
  });

  it('画像の 1枚分：利用者の API のサムネイル・元の画像のアドレス', () => {
    expect(toProjectLibraryImageItem(3, projectLibraryImage())).toEqual({
      id: 7,
      name: 'chara_01.png',
      sizeText: '1200×1600',
      thumbnailUrl: '/api/projects/3/library-images/7/thumbnail',
      originalUrl: '/api/projects/3/library-images/7/original',
    });
  });

  describe('toLibraryImagesLoadStatus', () => {
    it('取得中・失敗したあとの取り直しの間は loading、読み込めたら null', () => {
      expect(toLibraryImagesLoadStatus({ ...LOADED, isPending: true })).toEqual({
        kind: 'loading',
      });
      expect(toLibraryImagesLoadStatus(failed(new ApiError(500, 'error'), true))).toEqual({
        kind: 'loading',
      });
      expect(toLibraryImagesLoadStatus(LOADED)).toBeNull();
    });

    it('404 は「この画像ライブラリは使えません」、403 は「この機能はこのプロジェクトでは使えません」', () => {
      expect(toLibraryImagesLoadStatus(failed(new ApiError(404, 'error')))).toEqual({
        kind: 'unavailable',
        message: LIBRARY_UNAVAILABLE_MESSAGE,
      });
      expect(toLibraryImagesLoadStatus(failed(new ApiError(403, 'error')))).toEqual({
        kind: 'forbidden',
        message: 'この機能はこのプロジェクトでは使えません',
      });
    });

    it('そのほかは「画像の一覧を読み込めませんでした（500）」', () => {
      expect(toLibraryImagesLoadStatus(failed(new ApiError(500, 'error')))).toEqual({
        kind: 'error',
        message: '画像の一覧を読み込めませんでした（500）',
      });
      expect(toLibraryImagesLoadStatus(failed(new TypeError('x')))).toEqual({
        kind: 'error',
        message: '画像の一覧を読み込めませんでした（サーバーに接続できませんでした）',
      });
    });
  });

  it('プロジェクトの情報を取り直すのは 404・403 のときだけ', () => {
    expect(shouldRefetchProject(new ApiError(404, 'error'))).toBe(true);
    expect(shouldRefetchProject(new ApiError(403, 'error'))).toBe(true);
    expect(shouldRefetchProject(new ApiError(500, 'error'))).toBe(false);
    expect(shouldRefetchProject(null)).toBe(false);
  });
});
