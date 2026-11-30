import type {
  ImageSearchResponse,
  ImageSearchResult,
  ProjectLibraryImage,
} from '../../src/services/imageSearch/types';

// 画像検索のテストで使う値（25_api_image_search.md の「6.」「11.」の JSON の例の形）

/** 結果の 1枚分 */
export function searchResult(overrides: Partial<ImageSearchResult> = {}): ImageSearchResult {
  return {
    image_id: 7,
    name: 'chara_01.png',
    width: 1200,
    height: 1600,
    score: 0.934,
    is_near_duplicate: false,
    ...overrides,
  };
}

/** 同じキャラの検索の応答 */
export function characterResponse(
  results: ImageSearchResult[] = [
    searchResult(),
    searchResult({ image_id: 8, name: 'b.png', score: 0.71 }),
  ],
  searchedCount = 24,
): ImageSearchResponse {
  return { mode: 'character', threshold: null, searched_count: searchedCount, results };
}

/** 類似画像の検索の応答（1枚目が「ほぼ同じ」） */
export function similarResponse(
  results: ImageSearchResult[] = [
    searchResult({ score: 0.95, is_near_duplicate: true }),
    searchResult({ image_id: 8, name: 'b.png', score: 0.5 }),
  ],
  searchedCount = 24,
): ImageSearchResponse {
  return { mode: 'similar', threshold: 0.8, searched_count: searchedCount, results };
}

/** 画像ライブラリの画像の一覧の 1枚分（利用者の API。ready の画像だけ） */
export function projectLibraryImage(
  overrides: Partial<ProjectLibraryImage> = {},
): ProjectLibraryImage {
  return {
    id: 7,
    name: 'chara_01.png',
    width: 1200,
    height: 1600,
    created_at: '2026-11-25T10:00:00Z',
    ...overrides,
  };
}
