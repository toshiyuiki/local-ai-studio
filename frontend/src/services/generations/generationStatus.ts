import type { StatusTone } from '../text/statusTone';

// 生成のジョブ（画像生成・効果音・ボイス）で共通の、状態の表示・経過時間・取り直すかの判定
// （14_screen_image.md の「3.」の「生成の一覧」、19_screen_sound.md・1A_screen_voice.md の「3.」の「生成の一覧」）。
// 画像生成・効果音・ボイスは、状態の値と表示が同じ（27_api_sound.md・28_api_voice.md の「5.」）

/** 待ち・生成中の生成がある間、一覧を取り直す間隔（ミリ秒） */
export const GENERATIONS_POLL_INTERVAL_MS = 2000;

/** 生成中の経過時間を数え直す間隔（ミリ秒） */
export const ELAPSED_TICK_MS = 1000;

/** 説明（プロンプト）を一覧に出すときの最大の文字数 */
export const PROMPT_PREVIEW_LENGTH = 100;

/** 生成の状態 */
export type GenerationStatus = 'queued' | 'running' | 'completed' | 'error' | 'canceled';

/** 状態の表示に使う、生成の項目 */
export type GenerationStatusFields = {
  status: GenerationStatus;
  queue_position: number | null;
  started_at: string | null;
  error_message: string | null;
};

/** 待ち・生成中か */
export function isInProgress(generation: Pick<GenerationStatusFields, 'status'>): boolean {
  return generation.status === 'queued' || generation.status === 'running';
}

/** 待ち・生成中の生成が1つでもあるか（あれば一覧を取り直し続ける） */
export function hasInProgressGenerations(
  generations: readonly Pick<GenerationStatusFields, 'status'>[] | undefined,
): boolean {
  return (generations ?? []).some(isInProgress);
}

/**
 * 生成の一覧を取り直す間隔（TanStack Query の refetchInterval に渡す値）。
 * 待ち・生成中の生成がある間だけ 2 秒ごとに取り直す。読み込みのエラーの間は止める（「再読み込み」で取り直す）
 * @param state 一覧の問い合わせの状態（query.state）
 */
export function generationsRefetchInterval(state: {
  status: string;
  data: readonly Pick<GenerationStatusFields, 'status'>[] | undefined;
}): number | false {
  return state.status !== 'error' && hasInProgressGenerations(state.data)
    ? GENERATIONS_POLL_INTERVAL_MS
    : false;
}

/** 生成中の生成が1つでもあるか（あれば経過時間を数え直す） */
export function hasRunningGenerations(
  generations: readonly Pick<GenerationStatusFields, 'status'>[] | undefined,
): boolean {
  return (generations ?? []).some((generation) => generation.status === 'running');
}

/**
 * 経過時間の表示（「38秒」）。始めた日時からの秒数（切り捨て）。
 * ブラウザとサーバーの時計のずれで負になるときは 0 秒とする
 * @param now 今の時刻（ミリ秒）
 */
export function formatElapsed(startedAt: string, now: number): string {
  const started = new Date(startedAt).getTime();
  if (Number.isNaN(started)) return '';
  const seconds = Math.max(0, Math.floor((now - started) / 1000));
  return `${seconds}秒`;
}

/** 状態の文字の色（03_ui_policy.md の「4.」の「色」の注） */
export const GENERATION_STATUS_TONES: Record<GenerationStatus, StatusTone | null> = {
  queued: 'warning',
  running: 'warning',
  completed: 'success',
  error: 'danger',
  canceled: null,
};

/** 状態の表示（「待ち（前に2件）」「生成中（38秒）」「完了」など） */
export function generationStatusText(generation: GenerationStatusFields, now: number): string {
  switch (generation.status) {
    case 'queued':
      return generation.queue_position === null || generation.queue_position === 0
        ? '待ち（次に始まります）'
        : `待ち（前に${generation.queue_position}件）`;
    case 'running': {
      const elapsed = generation.started_at ? formatElapsed(generation.started_at, now) : '';
      return elapsed ? `生成中（${elapsed}）` : '生成中';
    }
    case 'completed':
      return '完了';
    case 'error':
      return generation.error_message
        ? `失敗しました：${generation.error_message}`
        : '失敗しました';
    case 'canceled':
      return '取り消しました';
  }
}

/** 説明（プロンプト）の先頭 100 文字（超えたら「…」を付ける。絵文字なども1文字として数える） */
export function previewPrompt(prompt: string): string {
  const chars = Array.from(prompt);
  if (chars.length <= PROMPT_PREVIEW_LENGTH) return prompt;
  return `${chars.slice(0, PROMPT_PREVIEW_LENGTH).join('')}…`;
}
