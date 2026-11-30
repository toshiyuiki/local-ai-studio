import { formatCount } from '../../../services/text/countFormat';
import { UPLOAD_REFRESH_INTERVAL_MS } from '../../../services/admin/imageUpload';
import {
  libraryImageOriginalUrl,
  libraryImageThumbnailUrl,
} from '../../../services/admin/imageLibrariesApi';
import type { LibraryImage, LibraryImageStatus } from '../../../services/admin/types';
import type { StatusTone } from '../../../services/text/statusTone';

// 画像ライブラリの詳細の「画像」の区画で使う Model（16_screen_image_search.md の「3.」の「画像の一覧」）

/** 画像の一覧の 1枚分 */
export type LibraryImageItem = {
  id: number;
  /** ファイル名 */
  name: string;
  /** 「1200×1600・512KB」の形（ready のとき。ほかは「512KB」だけ） */
  sizeText: string;
  /** 「待機中」「処理中」「エラー」（ready のときは null で出さない） */
  statusText: string | null;
  /** 状態の文字の色（待機中・処理中は warning、エラーは danger。ready のときは null） */
  statusTone: StatusTone | null;
  /** エラーの理由（エラーのときだけ。なければ null） */
  errorMessage: string | null;
  /** サムネイルのアドレス（ready のときだけ。ほかは null で、灰色の枠に状態の文字を出す） */
  thumbnailUrl: string | null;
  /** 元の画像のアドレス（サムネイルを押したときに大きく表示する） */
  originalUrl: string;
  /** 「やり直す」を出すか（エラーのとき） */
  canRetry: boolean;
};

/**
 * 特徴を待っている・作っている画像がある間、画像の一覧を取り直す間隔（ミリ秒。ナレッジの文書と同じ）。
 * 登録中の取り直しの最短の間隔（UPLOAD_REFRESH_INTERVAL_MS）と同じ値にする
 */
export const LIBRARY_IMAGES_POLL_INTERVAL_MS = UPLOAD_REFRESH_INTERVAL_MS;

/** 状態の表示（ready のときは出さない） */
const STATUS_LABELS: Record<LibraryImageStatus, string | null> = {
  pending: '待機中',
  processing: '処理中',
  ready: null,
  error: 'エラー',
};

/** 状態の文字の色（03_ui_policy.md の「4.」の「色」の注。ready は文字を出さないので null） */
const STATUS_TONES: Record<LibraryImageStatus, StatusTone | null> = {
  pending: 'warning',
  processing: 'warning',
  ready: null,
  error: 'danger',
};

/** 待機中・処理中の画像が1つでもあるか（あれば、画像の一覧を取り直し続ける） */
export function hasInProgressImages(images: readonly LibraryImage[] | undefined): boolean {
  return (images ?? []).some(
    (image) => image.status === 'pending' || image.status === 'processing',
  );
}

/**
 * 画像の大きさ（バイト）を「512KB」の形にする（1KB = 1024 バイト。四捨五入し、0 より大きければ 1KB 以上。
 * 1,024KB 以上も KB のまま「10,240KB」の形にする）
 */
export function formatImageBytes(bytes: number): string {
  const kilobytes = bytes > 0 ? Math.max(1, Math.round(bytes / 1024)) : 0;
  return `${formatCount(kilobytes)}KB`;
}

/** 画像の一覧の 1枚分を作る */
export function toLibraryImageItem(libraryId: number, image: LibraryImage): LibraryImageItem {
  const ready = image.status === 'ready';
  const bytes = formatImageBytes(image.byte_size);
  const hasSize = ready && image.width !== null && image.height !== null;
  return {
    id: image.id,
    name: image.name,
    sizeText: hasSize ? `${image.width}×${image.height}・${bytes}` : bytes,
    statusText: STATUS_LABELS[image.status],
    statusTone: STATUS_TONES[image.status],
    errorMessage: image.status === 'error' ? image.error_message : null,
    thumbnailUrl: ready ? libraryImageThumbnailUrl(libraryId, image.id) : null,
    originalUrl: libraryImageOriginalUrl(libraryId, image.id),
    canRetry: image.status === 'error',
  };
}

/** 一覧の上の件数（「24 枚（待機中 3・処理中 1・エラー 0）」） */
export function libraryImagesSummaryText(images: readonly LibraryImage[]): string {
  const count = (status: LibraryImageStatus) =>
    images.filter((image) => image.status === status).length;
  return (
    `${formatCount(images.length)} 枚（待機中 ${count('pending')}・処理中 ${count('processing')}` +
    `・エラー ${count('error')}）`
  );
}

/** 画像を削除する確認の文言 */
export function deleteLibraryImageConfirmMessage(name: string): string {
  return `「${name}」を削除します`;
}

/** 「画像」の区画に渡す値 */
export type LibraryImagesSectionProps = {
  libraryId: number;
};
