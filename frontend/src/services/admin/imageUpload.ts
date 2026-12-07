import { ApiError } from '../../api/client';
import { checkImageFile, FileReadError } from '../images/imageFile';
import { countChars } from '../text/charCount';
import { toMutationErrorMessage } from './errorMessages';
import { PROCESSING_POLL_INTERVAL_MS } from './processingStatus';

// 画像ライブラリへの画像の追加の Model（16_screen_image_search.md の「3.」の「画像の追加」）。
// 選んだファイルの確認、1枚ずつ順に送る処理・中止・結果の集計を行う。React に依存しない

/** 一度に選べる画像の数の上限 */
export const MAX_IMAGES_PER_UPLOAD = 200;

/** 登録できるファイル名の文字数の上限（API の上限と同じ） */
export const IMAGE_NAME_MAX_CHARS = 200;

/** 画像の追加の文言 */
export const IMAGE_UPLOAD_MESSAGES = {
  extension: 'JPEG・PNG・WebP の画像だけ登録できます',
  size: '10MB を超えています',
  // API では 422 になり、画面に理由を出せないため、画面でも確かめる（ナレッジの文書と同じ。仕様にない文言）
  nameTooLong: 'ファイル名は 200 文字以内にしてください',
  tooMany: `一度に選べるのは ${MAX_IMAGES_PER_UPLOAD} 枚までです`,
  // ファイルを読み込めなかったとき（選んだあとに消された、など。仕様にない場面のため画面で決めた文言）
  read: 'ファイルを読み込めませんでした',
  // 中止したとき（仕様にない文言のため画面で決めた）
  aborted: '中止しました。送っていない画像は登録されていません',
} as const;

/** 選んだファイル 1つ分 */
export type UploadCandidate = {
  /** 選んだ順の番号（同じ名前のファイルを選んでも区別できるように） */
  key: number;
  file: File;
  /** 送る名前（選んだファイルの名前をそのまま使う） */
  name: string;
  /** 大きさ（バイト） */
  byteSize: number;
  /** 送る前の確認に通らなかった理由（通れば null。通らないファイルは送らない） */
  problem: string | null;
};

/** 選んだファイルが、一度に選べる数を超えているか（超えていれば、どれも送らない） */
export function isTooManyFiles(files: readonly unknown[]): boolean {
  return files.length > MAX_IMAGES_PER_UPLOAD;
}

/** 1つのファイルを確かめる（拡張子 → ファイル名の長さ → 大きさの順）。通れば null */
export function checkUploadFile(file: { name: string; size: number }): string | null {
  const problem = checkImageFile(file);
  if (problem === 'extension') return IMAGE_UPLOAD_MESSAGES.extension;
  if (countChars(file.name) > IMAGE_NAME_MAX_CHARS) return IMAGE_UPLOAD_MESSAGES.nameTooLong;
  if (problem === 'size') return IMAGE_UPLOAD_MESSAGES.size;
  return null;
}

/** 選んだファイルを、選んだ順に確かめる */
export function toUploadCandidates(files: readonly File[]): UploadCandidate[] {
  return files.map((file, index) => ({
    key: index,
    file,
    name: file.name,
    byteSize: file.size,
    problem: checkUploadFile(file),
  }));
}

/** 送る前の確認に通ったものだけを返す */
export function sendableCandidates(candidates: readonly UploadCandidate[]): UploadCandidate[] {
  return candidates.filter((candidate) => candidate.problem === null);
}

/** 送れなかったファイル */
export type UploadFailure = {
  key: number;
  name: string;
  /** API のメッセージ（409・400 など）、または画面で決めた文言 */
  message: string;
};

/** 送った結果のまとめ */
export type UploadSummary = {
  /** 送る予定の数（確認に通ったファイルの数） */
  total: number;
  /** 送り終えた数（成功と失敗の合計） */
  done: number;
  /** 登録できた数 */
  succeeded: number;
  /** 送れなかったファイル（送った順） */
  failures: UploadFailure[];
  /** 中止したか（送っていないファイルが残っている） */
  aborted: boolean;
};

/** 送れなかったときの文言 */
export function uploadErrorMessage(error: unknown): string {
  if (error instanceof FileReadError) return IMAGE_UPLOAD_MESSAGES.read;
  return toMutationErrorMessage(error, '登録');
}

/** 送れなかったファイルの文言（「○○：（API のメッセージ）」） */
export function uploadFailureText(failure: Pick<UploadFailure, 'name' | 'message'>): string {
  return `${failure.name}：${failure.message}`;
}

/** 進み具合の文言（「12 / 30 枚を送信しました」） */
export function uploadProgressText(summary: Pick<UploadSummary, 'done' | 'total'>): string {
  return `${summary.done} / ${summary.total} 枚を送信しました`;
}

export type UploadOptions = {
  /** 1枚を送る（base64 にして POST する）。失敗したら例外を投げる */
  send: (candidate: UploadCandidate) => Promise<unknown>;
  /** 中止を押したか（次の1枚を送る前に確かめる。送っている1枚は止めない） */
  shouldStop: () => boolean;
  /** 1枚を送り終えるたびに呼ぶ（進み具合の表示と、画像の一覧の取り直しに使う） */
  onProgress?: (summary: UploadSummary, succeeded: boolean) => void;
};

/**
 * 確認に通ったファイルを、1枚ずつ順に送る（並行には送らない）。
 * 1枚が失敗しても（409・400 など）、残りを続けて送る。中止したら、送っている1枚が終わったところで止める。
 * ログインの期限が切れた（401）ときは、ログイン画面へ移るので、残りは送らない
 */
export async function uploadSequentially(
  candidates: readonly UploadCandidate[],
  { send, shouldStop, onProgress }: UploadOptions,
): Promise<UploadSummary> {
  const targets = sendableCandidates(candidates);
  const summary: UploadSummary = {
    total: targets.length,
    done: 0,
    succeeded: 0,
    failures: [],
    aborted: false,
  };
  for (const target of targets) {
    if (shouldStop()) {
      summary.aborted = true;
      break;
    }
    let succeeded = true;
    let unauthorized = false;
    try {
      await send(target);
      summary.succeeded += 1;
    } catch (error) {
      succeeded = false;
      summary.failures.push({
        key: target.key,
        name: target.name,
        message: uploadErrorMessage(error),
      });
      unauthorized = error instanceof ApiError && error.status === 401;
    }
    summary.done += 1;
    onProgress?.({ ...summary, failures: [...summary.failures] }, succeeded);
    if (unauthorized) break;
  }
  return summary;
}

/** 登録中に画像の一覧を取り直す最短の間隔（ミリ秒。画像の一覧の取り直しの間隔（3 秒）と同じ） */
export const UPLOAD_REFRESH_INTERVAL_MS = PROCESSING_POLL_INTERVAL_MS;

export type ThrottledRefresh = {
  /** 1枚を登録できたときに呼ぶ。最初の 1 回と、前に取り直してから間隔がたったときだけ取り直す */
  request: () => void;
  /** 送り終えたときに呼ぶ。まだ取り直していない分があれば、もう 1 回取り直す */
  flush: () => void;
};

/**
 * 登録中の画像の一覧の取り直しを間引く（16_screen_image_search.md の「3.」の「画像の追加」）。
 * 時計では待たず、次の 1 枚を登録できたときに間隔を確かめる。間引いた分は flush でまとめて取り直す
 */
export function createThrottledRefresh(
  refresh: () => void,
  intervalMs: number = UPLOAD_REFRESH_INTERVAL_MS,
  // 端末の時刻を変えても間隔がずれないように、Date.now でなく performance.now で測る
  now: () => number = () => performance.now(),
): ThrottledRefresh {
  let lastRefreshedAt: number | null = null;
  let pending = false;
  function run() {
    lastRefreshedAt = now();
    pending = false;
    refresh();
  }
  return {
    request() {
      if (lastRefreshedAt === null || now() - lastRefreshedAt >= intervalMs) run();
      else pending = true;
    },
    flush() {
      if (pending) run();
    },
  };
}
