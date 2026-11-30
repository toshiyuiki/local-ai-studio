import type { ImageLibrary, ImageLibraryUpdate } from '../../../services/admin/types';

// 画像ライブラリの追加・詳細の画面で使う Model（入力と、変えた項目の取り出し。16_screen_image_search.md の「3.」）

/** 画像ライブラリの一覧の画面のパス */
export const IMAGE_LIBRARIES_PATH = '/admin/image-libraries';

/** 画像ライブラリの詳細の画面のパス */
export function imageLibraryPath(libraryId: number): string {
  return `${IMAGE_LIBRARIES_PATH}/${libraryId}`;
}

/** 入力欄の名前（エラーを出すもの） */
export type ImageLibraryFormField = 'name' | 'description';

/** 基本の情報の入力 */
export type ImageLibraryDraft = {
  name: string;
  description: string;
};

/** サーバーの値から、入力の初期値を作る */
export function toImageLibraryDraft(library: ImageLibrary): ImageLibraryDraft {
  return { name: library.name, description: library.description };
}

/** 変えた項目だけを、PATCH で送る形にする（変えた項目がなければ空のオブジェクト） */
export function changedImageLibraryFields(
  library: ImageLibrary,
  draft: ImageLibraryDraft,
): ImageLibraryUpdate {
  const body: ImageLibraryUpdate = {};
  if (draft.name !== library.name) body.name = draft.name;
  if (draft.description !== library.description) body.description = draft.description;
  return body;
}

/** アーカイブする確認の文言 */
export const IMAGE_LIBRARY_ARCHIVE_CONFIRM_MESSAGE =
  'この画像ライブラリは画像検索で使えなくなります。画像は残り、解除すれば元に戻ります';
