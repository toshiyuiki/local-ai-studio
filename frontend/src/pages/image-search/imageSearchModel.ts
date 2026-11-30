import { ApiError } from '../../api/client';
import { formatCount } from '../../services/text/countFormat';
import { projectLibraryImageThumbnailUrl } from '../../services/imageSearch/imageSearchApi';
import type {
  ImageSearchMode,
  ImageSearchResponse,
  ImageSearchResult,
} from '../../services/imageSearch/types';
import { imageMimeTypeFromName, type ImageFileProblem } from '../../services/images/imageFile';
import { FEATURE_DISABLED_MESSAGE } from '../../services/projects/features';

// 画像検索の画面だけで使う Model（16_screen_image_search.md の「4.」）。
// 検索の種類、画像の確認の文言、結果の表示、エラーの扱いを決める（ライブラリの選び方は services/imageSearch/librarySelection.ts）

/** 取得する件数（API の既定と同じ 20 件で固定する） */
export const IMAGE_SEARCH_LIMIT = 20;

/** 検索の種類の選択肢 */
export type ImageSearchModeOption = {
  value: ImageSearchMode;
  label: string;
  /** 下に小さく出す説明 */
  description: string;
};

/** 検索の種類の選択肢（この順に出す。既定は先頭の「同じキャラ」） */
export const MODE_OPTIONS: readonly ImageSearchModeOption[] = [
  {
    value: 'character',
    label: '同じキャラ',
    description: '同じキャラクターが写っている画像を、近い順に探します',
  },
  {
    value: 'similar',
    label: '類似画像',
    description:
      '見た目がほぼ同じ画像（トリミング・縮小・色の違いなど）を探します。ほぼ同じものに印を付けます',
  },
];

/** 検索の種類の既定 */
export const DEFAULT_MODE: ImageSearchMode = 'character';

/** 送る前の確認に通らなかったときの文言（画像の欄の下に出す） */
export function imageProblemMessage(problem: ImageFileProblem): string {
  return problem === 'extension'
    ? 'JPEG・PNG・WebP の画像を選んでください'
    : '10MB までの画像を選んでください';
}

/** 選んだ画像を読み込めなかったときの文言 */
export const IMAGE_READ_ERROR_MESSAGE = '画像を読み込めませんでした。もう一度選んでください';

/**
 * 選んだ画像のプレビューのアドレス（data URL）を作る。
 * 形式はファイルの type を使い、空なら拡張子から決める
 */
export function imageDataUrl(file: { name: string; type: string }, base64: string): string {
  const mime = file.type || (imageMimeTypeFromName(file.name) ?? 'image/*');
  return `data:${mime};base64,${base64}`;
}

/** 検索のエラーで画面ですること */
export type SearchErrorAction = {
  /** 結果の場所に出す文言（なければ null） */
  message: string | null;
  /** プロジェクトの情報を取り直すか（ライブラリの割り当て・画像検索の有効・無効が変わったため） */
  refetchProject: boolean;
};

/** 画像の特徴を作るサービスに接続できないときの文言（503。API の detail がないときに使う） */
export const EMBEDDER_UNAVAILABLE_MESSAGE = '画像の特徴を作るサービスに接続できません';

/** 検索のエラーを、画面ですることに変える（16_screen_image_search.md の「4.」の「エラー」の表） */
export function toSearchErrorAction(error: unknown): SearchErrorAction {
  if (!(error instanceof ApiError)) {
    return {
      message: '検索できませんでした（サーバーに接続できませんでした）',
      refetchProject: false,
    };
  }
  switch (error.status) {
    case 400:
      // 使えないライブラリ（「この画像ライブラリは使えません」）・画像として読めない など。
      // どちらも API のメッセージを出す。使えないライブラリのときに選択肢を最新にするため、
      // 400 のときはプロジェクトの情報を取り直す（画像生成の画面と同じ）
      return { message: error.detail ?? '検索できませんでした（400）', refetchProject: true };
    case 403:
      // 画像検索が無効になった（取り直すと「この機能はこのプロジェクトでは使えません」の表示に変わる）
      return { message: error.detail ?? FEATURE_DISABLED_MESSAGE, refetchProject: true };
    case 503:
      return { message: error.detail ?? EMBEDDER_UNAVAILABLE_MESSAGE, refetchProject: false };
    case 401:
      // 期限切れ（api/client.ts がログイン画面へ移す）
      return { message: null, refetchProject: false };
    default:
      return { message: `検索できませんでした（${error.status}）`, refetchProject: false };
  }
}

/** 結果がない（ライブラリに ready の画像がない）ときの文言 */
export const EMPTY_RESULTS_MESSAGE = '登録された画像がありません';

/** スコアを「0.934」の形にする */
export function formatScore(score: number): string {
  return score.toFixed(3);
}

/** 結果の上に出す件数の文言 */
export type ResultSummary = {
  /** 「24 枚から探しました」 */
  searched: string;
  /** 類似画像のときの「ほぼ同じ（スコア 0.80 以上）：2 枚」。同じキャラのときは null */
  nearDuplicates: string | null;
};

/**
 * しきい値の表示。スコアと同じ小数第 3 位までで、3 桁目が 0 なら 2 桁にする（0.8 → 0.80、0.805 → 0.805）。
 * 2 桁に丸めると、実際の判定とずれることがあるため
 */
export function formatThreshold(threshold: number): string {
  return threshold.toFixed(3).replace(/0$/, '');
}

/** 結果の上に出す件数の文言を作る */
export function toResultSummary(response: ImageSearchResponse): ResultSummary {
  const searched = `${formatCount(response.searched_count)} 枚から探しました`;
  if (response.mode !== 'similar') return { searched, nearDuplicates: null };
  const count = response.results.filter((result) => result.is_near_duplicate).length;
  const threshold =
    response.threshold !== null ? `（スコア ${formatThreshold(response.threshold)} 以上）` : '';
  return { searched, nearDuplicates: `ほぼ同じ${threshold}：${formatCount(count)} 枚` };
}

/** 結果のグリッドの 1枚分 */
export type ImageSearchResultItem = {
  id: number;
  /** 順位（1 から） */
  rank: number;
  /** ファイル名 */
  name: string;
  /** 「0.934」 */
  score: string;
  /** 「ほぼ同じ」の印を付けるか */
  isNearDuplicate: boolean;
  /** サムネイルのアドレス */
  thumbnailUrl: string;
};

/** 結果のグリッドの 1枚分を作る（results は近い順に並んでいる） */
export function toResultItem(
  projectId: number,
  result: ImageSearchResult,
  index: number,
): ImageSearchResultItem {
  return {
    id: result.image_id,
    rank: index + 1,
    name: result.name,
    score: formatScore(result.score),
    isNearDuplicate: result.is_near_duplicate,
    thumbnailUrl: projectLibraryImageThumbnailUrl(projectId, result.image_id),
  };
}
