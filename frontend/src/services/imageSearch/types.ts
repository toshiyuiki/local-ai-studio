// 画像検索の API（25_api_image_search.md の「6.」「11.」）の型。
// backend の OpenAPI から作った型を、画面で使う名前で書き出す（06_frontend_architecture.md の「8.」）
import type { ImageSearchRequest } from '../../api/generated/types.gen';

export type {
  ImageSearchRequest,
  ImageSearchResponse,
  ImageSearchResult,
  ProjectLibraryImage,
} from '../../api/generated/types.gen';

/** 検索の種類（character：同じキャラ、similar：類似画像） */
export type ImageSearchMode = ImageSearchRequest['mode'];
