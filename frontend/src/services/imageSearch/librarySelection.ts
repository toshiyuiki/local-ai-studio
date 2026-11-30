import type { ProjectImageLibrarySummary } from '../projects/types';

// 画像ライブラリの選び方（16_screen_image_search.md の「4.」「8.」）。
// 画像検索の画面と画像ライブラリの画面で共通に使う（refactor/8 で両方の画面の Model から移した）

/** 選択欄に出す画像ライブラリ（GET /api/projects/{id} の image_libraries の1件のうち、ID と名前） */
export type SelectableImageLibrary = Pick<ProjectImageLibrarySummary, 'id' | 'name'>;

/** 使える画像ライブラリがないときの文言 */
export const NO_IMAGE_LIBRARY_MESSAGE =
  '使える画像ライブラリがありません。管理者に連絡してください';

/** ライブラリを選んでいないときの選択肢の文言 */
export const LIBRARY_PLACEHOLDER_LABEL = '選んでください';

/**
 * 使うライブラリ。
 * 選んだライブラリが、今も使えるライブラリの中にあればそれ。なければ、使えるライブラリが1つだけならそれ。
 * ほかは null（選んでもらう）。受け取ったライブラリの型のまま返す（説明などを持つ画面のため）
 */
export function chooseImageLibrary<T extends { id: number }>(
  libraries: readonly T[],
  choice: number | null,
): T | null {
  const chosen = libraries.find((library) => library.id === choice);
  if (chosen) return chosen;
  return libraries.length === 1 ? libraries[0] : null;
}

/** ライブラリの選択欄の選択肢（値は ID の文字列。選んでいないときは先頭に「選んでください」を付ける） */
export function imageLibraryOptions(
  libraries: readonly SelectableImageLibrary[],
  selected: SelectableImageLibrary | null,
): { value: string; label: string }[] {
  const options = libraries.map((library) => ({ value: String(library.id), label: library.name }));
  return selected ? options : [{ value: '', label: LIBRARY_PLACEHOLDER_LABEL }, ...options];
}

/** 選択欄の値（ID の文字列）を ID にする（数字でなければ null） */
export function toImageLibraryId(value: string): number | null {
  const id = Number(value);
  return value !== '' && Number.isSafeInteger(id) && id > 0 ? id : null;
}
