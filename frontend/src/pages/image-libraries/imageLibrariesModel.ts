import {
  projectLibraryImageOriginalUrl,
  projectLibraryImageThumbnailUrl,
} from '../../services/imageSearch/imageSearchApi';
import type { ProjectLibraryImage } from '../../services/imageSearch/types';
import {
  isForbiddenError,
  isLoadingQuery,
  isNotFoundError,
  toLoadErrorMessage,
  type QueryState,
} from '../../services/errors/loadErrors';
import { FEATURE_DISABLED_MESSAGE } from '../../services/projects/features';
import type { ProjectImageLibrarySummary } from '../../services/projects/types';
import { formatCount } from '../../services/text/countFormat';

// 画像ライブラリの画面だけで使う Model（16_screen_image_search.md の「8.」）。
// 件数・画像の表示、読み込みのエラーの扱いを決める。
// ライブラリの選び方は画像検索の画面と共通（services/imageSearch/librarySelection.ts）

/** 画像がないときの文言 */
export const EMPTY_IMAGES_MESSAGE = '画像がありません';

/** 一覧の読み込みが 404（割り当てを外された・アーカイブされた）のときの文言 */
export const LIBRARY_UNAVAILABLE_MESSAGE = 'この画像ライブラリは使えません';

/** プロジェクトで使える画像ライブラリ（GET /api/projects/{id} の image_libraries の1件） */
export type ViewableImageLibrary = Pick<ProjectImageLibrarySummary, 'id' | 'name' | 'description'>;

/** ライブラリの説明（空・空白だけなら null で出さない） */
export function libraryDescription(library: ViewableImageLibrary): string | null {
  return library.description.trim() !== '' ? library.description : null;
}

/** 一覧の上の件数（「45 枚」） */
export function imagesCountText(count: number): string {
  return `${formatCount(count)} 枚`;
}

/** 画像の大きさ（「1200×1600」） */
export function imageSizeText(image: Pick<ProjectLibraryImage, 'width' | 'height'>): string {
  return `${image.width}×${image.height}`;
}

/** 画像の一覧の 1枚分 */
export type ProjectLibraryImageItem = {
  id: number;
  /** ファイル名 */
  name: string;
  /** 「1200×1600」 */
  sizeText: string;
  /** サムネイルのアドレス */
  thumbnailUrl: string;
  /** 元の画像のアドレス（サムネイルを押したときに大きく表示する） */
  originalUrl: string;
};

/** 画像の一覧の 1枚分を作る（API が登録した順に並べて返すので、並べ替えない） */
export function toProjectLibraryImageItem(
  projectId: number,
  image: ProjectLibraryImage,
): ProjectLibraryImageItem {
  return {
    id: image.id,
    name: image.name,
    sizeText: imageSizeText(image),
    thumbnailUrl: projectLibraryImageThumbnailUrl(projectId, image.id),
    originalUrl: projectLibraryImageOriginalUrl(projectId, image.id),
  };
}

/**
 * 画像の一覧の取得の状態（読み込めたときは null）。
 * - loading：取得中（失敗したあとの「再読み込み」の間も含む）
 * - unavailable：404。ライブラリが使えなくなった（再読み込みは出さない）
 * - forbidden：403。画像検索が無効になった（再読み込みは出さない）
 * - error：そのほか（「再読み込み」を出す）
 */
export type LibraryImagesLoadStatus =
  | { kind: 'loading' }
  | { kind: 'unavailable'; message: string }
  | { kind: 'forbidden'; message: string }
  | { kind: 'error'; message: string };

/** 画像の一覧の取得の状態を、表示の状態に変える（16_screen_image_search.md の「8.」の「エラー」の表） */
export function toLibraryImagesLoadStatus(query: QueryState): LibraryImagesLoadStatus | null {
  if (isLoadingQuery(query)) return { kind: 'loading' };
  if (!query.isError) return null;
  if (isNotFoundError(query.error)) {
    return { kind: 'unavailable', message: LIBRARY_UNAVAILABLE_MESSAGE };
  }
  if (isForbiddenError(query.error)) {
    return { kind: 'forbidden', message: FEATURE_DISABLED_MESSAGE };
  }
  return { kind: 'error', message: toLoadErrorMessage(query.error, '画像の一覧') };
}

/**
 * 読み込みのエラーのあとに、プロジェクトの情報を取り直すか。
 * 404（ライブラリの割り当て・アーカイブが変わった）は選択肢を最新にするため、
 * 403（画像検索が無効になった）は無効の表示に変えるため
 */
export function shouldRefetchProject(error: unknown): boolean {
  return isNotFoundError(error) || isForbiddenError(error);
}
