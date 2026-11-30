import type { ImageLibrary, ProjectImageLibrary } from '../../../services/admin/types';

// プロジェクトの詳細の「利用できる画像ライブラリ」の区画で使う Model
// （16_screen_image_search.md の「3.」。ナレッジの区画（projectKnowledgeBases.ts）と同じ）

/** 画像ライブラリのチェックボックス 1つ分の元になる値 */
export type ImageLibraryOption = {
  id: number;
  name: string;
  /** アーカイブしている（割り当てているものだけが並ぶ） */
  archived: boolean;
};

/** 名前の順に並べるための比較 */
function compareNames(a: ImageLibraryOption, b: ImageLibraryOption): number {
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return a.id - b.id;
}

/**
 * チェックボックスに並べる画像ライブラリを作る（名前の順）。
 * アーカイブしていない画像ライブラリと、割り当てている画像ライブラリ（アーカイブしたものも）を並べる
 * @param all 画像ライブラリの一覧（アーカイブしたものも含む）
 * @param assigned プロジェクトに割り当てている画像ライブラリ
 */
export function toImageLibraryOptions(
  all: readonly ImageLibrary[],
  assigned: readonly ProjectImageLibrary[],
): ImageLibraryOption[] {
  const options = new Map<number, ImageLibraryOption>();
  for (const library of all) {
    if (!library.is_archived) {
      options.set(library.id, { id: library.id, name: library.name, archived: false });
    }
  }
  for (const library of assigned) {
    if (options.has(library.id)) continue;
    // 画像ライブラリの一覧の値が新しければそちらを使う（名前の変更・アーカイブの解除の直後など）
    const latest = all.find((item) => item.id === library.id);
    options.set(library.id, {
      id: library.id,
      name: latest?.name ?? library.name,
      archived: latest?.is_archived ?? library.is_archived,
    });
  }
  return [...options.values()].sort(compareNames);
}

/** チェックボックスの文言（アーカイブしたものには「（アーカイブ済み）」と添える） */
export function imageLibraryOptionLabel(option: ImageLibraryOption): string {
  return option.archived ? `${option.name}（アーカイブ済み）` : option.name;
}

/** 画像検索が無効なプロジェクトで出す注意 */
export const IMAGE_SEARCH_DISABLED_NOTICE =
  '画像検索が無効のため、メンバーはこの画像ライブラリを使えません';

/** 「利用できる画像ライブラリ」の区画に渡す値 */
export type ProjectImageLibrariesSectionProps = {
  projectId: number;
  /** プロジェクトで画像検索が有効か（保存済みの値） */
  imageSearchEnabled: boolean;
};
