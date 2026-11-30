import { describe, expect, it } from 'vitest';
import {
  changedImageLibraryFields,
  IMAGE_LIBRARY_ARCHIVE_CONFIRM_MESSAGE,
  imageLibraryPath,
  toImageLibraryDraft,
} from '../../../../src/pages/admin/image-libraries/imageLibraryForm';
import { IMAGE_LIBRARY } from '../../../helpers/adminFixtures';

describe('imageLibraryForm', () => {
  it('変えた項目だけを取り出す', () => {
    const draft = toImageLibraryDraft(IMAGE_LIBRARY);
    expect(changedImageLibraryFields(IMAGE_LIBRARY, draft)).toEqual({});
    expect(changedImageLibraryFields(IMAGE_LIBRARY, { ...draft, name: '新しい名前' })).toEqual({
      name: '新しい名前',
    });
    expect(changedImageLibraryFields(IMAGE_LIBRARY, { ...draft, description: '' })).toEqual({
      description: '',
    });
  });

  it('詳細のパスと、アーカイブの確認の文言', () => {
    expect(imageLibraryPath(3)).toBe('/admin/image-libraries/3');
    expect(IMAGE_LIBRARY_ARCHIVE_CONFIRM_MESSAGE).toBe(
      'この画像ライブラリは画像検索で使えなくなります。画像は残り、解除すれば元に戻ります',
    );
  });
});
