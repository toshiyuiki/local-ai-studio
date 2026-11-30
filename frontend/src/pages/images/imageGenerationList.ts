import { ApiError } from '../../api/client';
import { formatDateTime } from '../../services/text/dateTime';
import { generatedImageUrl } from '../../services/images/paths';
import type { ImageGeneration } from '../../services/images/types';
import type { StatusTone } from '../../services/text/statusTone';
import { formatDecimal } from './imageGenerationForm';

// 画像生成の画面の生成の一覧の Model（14_screen_image.md の「3.」の「生成の一覧」）。
// 状態の表示、設定の要約、経過時間、取り直すかの判定、送信・操作のエラーの文言

/** 待ち・生成中の生成がある間、一覧を取り直す間隔（ミリ秒） */
export const GENERATIONS_POLL_INTERVAL_MS = 2000;

/** 生成中の経過時間を数え直す間隔（ミリ秒） */
export const ELAPSED_TICK_MS = 1000;

/** プロンプトを一覧に出すときの最大の文字数 */
export const PROMPT_PREVIEW_LENGTH = 100;

/** 生成がないときの文言 */
export const EMPTY_GENERATIONS_MESSAGE = 'まだ画像を生成していません';

/** 削除の確認の文言 */
export const DELETE_CONFIRM_MESSAGE = 'この生成を削除します。画像も見られなくなります';

/** 一覧の1件の画像 */
export type GenerationImageItem = {
  id: number;
  /** 画像のアドレス（押すと新しいタブで開く） */
  src: string;
  /** 代わりの文字（プロンプト） */
  alt: string;
};

/** 一覧の1件 */
export type GenerationItem = {
  id: number;
  status: ImageGeneration['status'];
  /** 状態の表示（「待ち（前に2件）」「生成中（38秒）」「完了」など） */
  statusText: string;
  /** 状態の文字の色（待ち・生成中は warning、完了は success、失敗は danger、取り消しは null） */
  statusTone: StatusTone | null;
  /** プロンプト（先頭 100 文字。超えたら「…」） */
  prompt: string;
  /** 設定の要約 */
  summary: string;
  /** 作った日時（「2026-11-20 10:00」の形） */
  createdAt: string;
  images: GenerationImageItem[];
  /** 「取り消す」を出すか（待ち・生成中） */
  canCancel: boolean;
  /** 「同じ設定で入力」「削除」を出すか（完了・失敗・取り消した） */
  canReuse: boolean;
};

/** 待ち・生成中か */
export function isInProgress(generation: Pick<ImageGeneration, 'status'>): boolean {
  return generation.status === 'queued' || generation.status === 'running';
}

/** 待ち・生成中の生成が1つでもあるか（あれば一覧を取り直し続ける） */
export function hasInProgressGenerations(
  generations: readonly Pick<ImageGeneration, 'status'>[] | undefined,
): boolean {
  return (generations ?? []).some(isInProgress);
}

/** 生成中の生成が1つでもあるか（あれば経過時間を数え直す） */
export function hasRunningGenerations(
  generations: readonly Pick<ImageGeneration, 'status'>[] | undefined,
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
const STATUS_TONES: Record<ImageGeneration['status'], StatusTone | null> = {
  queued: 'warning',
  running: 'warning',
  completed: 'success',
  error: 'danger',
  canceled: null,
};

/** 状態の表示 */
export function generationStatusText(generation: ImageGeneration, now: number): string {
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

/** プロンプトの先頭 100 文字（超えたら「…」を付ける。絵文字なども1文字として数える） */
export function previewPrompt(prompt: string): string {
  const chars = Array.from(prompt);
  if (chars.length <= PROMPT_PREVIEW_LENGTH) return prompt;
  return `${chars.slice(0, PROMPT_PREVIEW_LENGTH).join('')}…`;
}

/**
 * 設定の要約（モデル・LoRA と強さ・サイズ・サンプラーとステップ・CFG・シード・枚数）。
 * 例：「v1-5.safetensors / LoRA：lcm-lora.safetensors（1.0） / 512×512 / lcm・4 ステップ / CFG 1.5 / シード 42 / 1枚」
 */
export function generationSummary(generation: ImageGeneration): string {
  const loras =
    generation.loras.length === 0
      ? 'LoRA なし'
      : `LoRA：${generation.loras
          .map((lora) => `${lora.name}（${formatDecimal(lora.strength)}）`)
          .join('、')}`;
  return [
    generation.model,
    loras,
    `${generation.width}×${generation.height}`,
    `${generation.sampler}・${generation.steps} ステップ`,
    `CFG ${formatDecimal(generation.cfg)}`,
    `シード ${generation.seed}`,
    `${generation.batch_size}枚`,
  ].join(' / ');
}

/** 一覧の1件を作る */
export function toGenerationItem(
  generation: ImageGeneration,
  projectId: number,
  now: number,
): GenerationItem {
  return {
    id: generation.id,
    status: generation.status,
    statusText: generationStatusText(generation, now),
    statusTone: STATUS_TONES[generation.status],
    prompt: previewPrompt(generation.prompt),
    summary: generationSummary(generation),
    createdAt: formatDateTime(generation.created_at),
    images:
      generation.status === 'completed'
        ? [...generation.images]
            .sort((a, b) => a.index - b.index)
            .map((image) => ({
              id: image.id,
              src: generatedImageUrl(projectId, image.id),
              alt: generation.prompt,
            }))
        : [],
    canCancel: isInProgress(generation),
    canReuse: !isInProgress(generation),
  };
}

/** 生成の作成（「生成する」）のエラーのときにすること */
export type CreateErrorAction = {
  /** 入力欄の上に出す文言（なければ null） */
  message: string | null;
  /** プロジェクトの情報を取り直すか（モデル・LoRA の許可、画像生成の有効・無効が変わったため） */
  refetchProject: boolean;
};

/** 生成の作成のエラーを、画面ですることに変える（14_screen_image.md の「3.」の送信のエラーの表） */
export function toCreateErrorAction(error: unknown): CreateErrorAction {
  if (!(error instanceof ApiError)) {
    return {
      message: '生成を始められませんでした（サーバーに接続できませんでした）',
      refetchProject: false,
    };
  }
  switch (error.status) {
    case 400:
      // モデル・LoRA が使えない（管理者が許可を変えた）。取り直すと選択肢が変わる
      return {
        message: error.detail ?? '生成を始められませんでした（400）',
        refetchProject: true,
      };
    case 403:
      // 画像生成が無効になった（取り直すと「この機能はこのプロジェクトでは使えません」の表示に変わる）
      return { message: error.detail ?? null, refetchProject: true };
    case 409:
      // 待ちが 3 件
      return {
        message: error.detail ?? '生成を始められませんでした（409）',
        refetchProject: false,
      };
    case 401:
      // 期限切れ（api/client.ts がログイン画面へ移す）
      return { message: null, refetchProject: false };
    default:
      return { message: `生成を始められませんでした（${error.status}）`, refetchProject: false };
  }
}

/**
 * 取り消し・削除に失敗したときの文言（API のメッセージがあればそれを使う）
 * @param action 「取り消し」「削除」（「〜できませんでした」の前の部分）
 */
export function toOperationErrorMessage(error: unknown, action: string): string | null {
  if (error instanceof ApiError) {
    // 期限切れはログイン画面へ移るので、文言は出さない
    if (error.status === 401) return null;
    return error.detail ?? `${action}できませんでした（${error.status}）`;
  }
  return `${action}できませんでした（サーバーに接続できませんでした）`;
}
