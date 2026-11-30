import { describe, expect, it } from 'vitest';
import {
  LIBRARY_PLACEHOLDER_LABEL,
  chooseImageLibrary,
  imageLibraryOptions,
  toImageLibraryId,
} from '../../../src/services/imageSearch/librarySelection';

// 画像検索の画面と画像ライブラリの画面で共通の、ライブラリの選び方（refactor/8 で両方の画面の Model のテストをまとめた）

const LIB_A = { id: 1, name: '試しの画像', description: '' };
const LIB_B = { id: 2, name: '社内の資料', description: '説明' };

describe('services/imageSearch/librarySelection', () => {
  describe('chooseImageLibrary', () => {
    it('0 件なら null、1 件なら選んでいなくてもそれ', () => {
      expect(chooseImageLibrary([], null)).toBeNull();
      expect(chooseImageLibrary([LIB_A], null)).toBe(LIB_A);
    });

    it('複数あるときは、選んだものを使う。選んでいなければ null', () => {
      expect(chooseImageLibrary([LIB_A, LIB_B], 2)).toBe(LIB_B);
      expect(chooseImageLibrary([LIB_A, LIB_B], null)).toBeNull();
    });

    it('選んだライブラリが使えなくなったら、選んでいないのと同じ（残りが 1 件ならそれ、複数なら null）', () => {
      expect(chooseImageLibrary([LIB_A, LIB_B], 9)).toBeNull();
      expect(chooseImageLibrary([LIB_B], 1)).toBe(LIB_B);
      expect(chooseImageLibrary([LIB_A, { ...LIB_B, id: 3 }], 2)).toBeNull();
      expect(chooseImageLibrary([], 1)).toBeNull();
    });

    it('受け取ったライブラリの型のまま返す（説明も残る）', () => {
      expect(chooseImageLibrary([LIB_B], null)?.description).toBe('説明');
    });
  });

  it('選択肢は、選んでいないときだけ先頭に「選んでください」を付ける', () => {
    expect(LIBRARY_PLACEHOLDER_LABEL).toBe('選んでください');
    expect(imageLibraryOptions([LIB_A, LIB_B], null)).toEqual([
      { value: '', label: '選んでください' },
      { value: '1', label: '試しの画像' },
      { value: '2', label: '社内の資料' },
    ]);
    expect(imageLibraryOptions([LIB_A, LIB_B], LIB_A)).toEqual([
      { value: '1', label: '試しの画像' },
      { value: '2', label: '社内の資料' },
    ]);
  });

  it('選択欄の値を ID にする（空・数字でない・0 なら null）', () => {
    expect(toImageLibraryId('2')).toBe(2);
    expect(toImageLibraryId('')).toBeNull();
    expect(toImageLibraryId('abc')).toBeNull();
    expect(toImageLibraryId('0')).toBeNull();
  });
});
