import { describe, expect, it } from 'vitest';
import {
  IMAGE_SEARCH_DISABLED_NOTICE,
  imageLibraryOptionLabel,
  toImageLibraryOptions,
} from '../../../../src/pages/admin/projects/projectImageLibraries';
import {
  ARCHIVED_IMAGE_LIBRARY,
  IMAGE_LIBRARY,
  projectImageLibrary,
} from '../../../helpers/adminFixtures';

describe('projectImageLibraries', () => {
  it('アーカイブしていない画像ライブラリと、割り当てているもの（アーカイブ済みも）を名前の順に並べる', () => {
    const other = { ...IMAGE_LIBRARY, id: 3, name: 'あいう資料' };
    const options = toImageLibraryOptions(
      [IMAGE_LIBRARY, ARCHIVED_IMAGE_LIBRARY, other],
      [projectImageLibrary(ARCHIVED_IMAGE_LIBRARY)],
    );
    expect(options).toEqual([
      { id: 3, name: 'あいう資料', archived: false },
      { id: 1, name: 'キャラクター資料', archived: false },
      { id: 2, name: '古い資料', archived: true },
    ]);
  });

  it('割り当てていないアーカイブ済みの画像ライブラリは並べない', () => {
    expect(toImageLibraryOptions([ARCHIVED_IMAGE_LIBRARY], [])).toEqual([]);
  });

  it('一覧の値が新しければそちらを使う（アーカイブの解除の直後など）', () => {
    const assigned = projectImageLibrary(ARCHIVED_IMAGE_LIBRARY);
    expect(toImageLibraryOptions([], [assigned])).toEqual([
      { id: 2, name: '古い資料', archived: true },
    ]);
  });

  it('チェックボックスの文言と、画像検索が無効なときの注意', () => {
    expect(imageLibraryOptionLabel({ id: 2, name: '古い資料', archived: true })).toBe(
      '古い資料（アーカイブ済み）',
    );
    expect(imageLibraryOptionLabel({ id: 1, name: 'キャラクター資料', archived: false })).toBe(
      'キャラクター資料',
    );
    expect(IMAGE_SEARCH_DISABLED_NOTICE).toBe(
      '画像検索が無効のため、メンバーはこの画像ライブラリを使えません',
    );
  });
});
