import { ApiError } from '../../api/client';
import {
  GENERATION_STATUS_TONES,
  generationStatusText,
  isInProgress,
  previewPrompt,
} from '../../services/generations/generationStatus';
import { soundAudioUrl } from '../../services/sound/paths';
import type { SoundGeneration } from '../../services/sound/types';
import { formatDateTime } from '../../services/text/dateTime';
import type { StatusTone } from '../../services/text/statusTone';
import { formatSeconds } from './soundForm';

// 効果音の画面の生成の一覧の Model（19_screen_sound.md の「3.」の「生成の一覧」）。
// 設定の要約、ダウンロードのファイル名、一覧の1件、送信のエラーの文言。
// 状態の表示・経過時間・取り直すかの判定は画像生成と共通（services/generations/generationStatus.ts）

/** 生成がないときの文言 */
export const EMPTY_GENERATIONS_MESSAGE = 'まだ効果音を生成していません';

/** 削除の確認の文言 */
export const DELETE_CONFIRM_MESSAGE = 'この生成を削除します。音も聞けなくなります';

/** 完了した生成の音 */
export type SoundAudioItem = {
  /** 音のアドレス（<audio> と <a download> で使う） */
  src: string;
  /** 保存するファイル名（<a download>） */
  fileName: string;
};

/** 一覧の1件 */
export type SoundGenerationItem = {
  id: number;
  status: SoundGeneration['status'];
  /** 状態の表示（「待ち（前に2件）」「生成中（38秒）」「完了」など） */
  statusText: string;
  /** 状態の文字の色（待ち・生成中は warning、完了は success、失敗は danger、取り消しは null） */
  statusTone: StatusTone | null;
  /** 説明（先頭 100 文字。超えたら「…」） */
  prompt: string;
  /** 設定の要約（「3 秒 / ステップ 25 / シード 42」） */
  summary: string;
  /** 作った日時（「2026-12-05 10:00」の形） */
  createdAt: string;
  /** 音（完了した生成だけ。ほかは null） */
  audio: SoundAudioItem | null;
  /** 「取り消す」を出すか（待ち・生成中） */
  canCancel: boolean;
  /** 「同じ設定で入力」「削除」を出すか（完了・失敗・取り消した） */
  canReuse: boolean;
};

/** 設定の要約（長さ・ステップ・シード）。長さは小数第 1 位まで。例：「0.5 秒 / ステップ 25 / シード 42」 */
export function soundGenerationSummary(
  generation: Pick<SoundGeneration, 'seconds' | 'steps' | 'seed'>,
): string {
  return [
    `${formatSeconds(generation.seconds)} 秒`,
    `ステップ ${generation.steps}`,
    `シード ${generation.seed}`,
  ].join(' / ');
}

/** ダウンロードのファイル名（sound-{id}.flac） */
export function soundFileName(generationId: number): string {
  return `sound-${generationId}.flac`;
}

/** 一覧の1件を作る */
export function toSoundGenerationItem(
  generation: SoundGeneration,
  projectId: number,
  now: number,
): SoundGenerationItem {
  return {
    id: generation.id,
    status: generation.status,
    statusText: generationStatusText(generation, now),
    statusTone: GENERATION_STATUS_TONES[generation.status],
    prompt: previewPrompt(generation.prompt),
    summary: soundGenerationSummary(generation),
    createdAt: formatDateTime(generation.created_at),
    audio:
      generation.status === 'completed'
        ? {
            src: soundAudioUrl(projectId, generation.id),
            fileName: soundFileName(generation.id),
          }
        : null,
    canCancel: isInProgress(generation),
    canReuse: !isInProgress(generation),
  };
}

/** 生成の作成（「生成する」）のエラーのときにすること */
export type CreateErrorAction = {
  /** 入力欄の上に出す文言（なければ null） */
  message: string | null;
  /** プロジェクトの情報を取り直すか（効果音の有効・無効が変わったため） */
  refetchProject: boolean;
};

/** 生成の作成のエラーを、画面ですることに変える（19_screen_sound.md の「3.」の送信のエラー。画像生成と同じ） */
export function toCreateErrorAction(error: unknown): CreateErrorAction {
  if (!(error instanceof ApiError)) {
    return {
      message: '生成を始められませんでした（サーバーに接続できませんでした）',
      refetchProject: false,
    };
  }
  switch (error.status) {
    case 403:
      // 効果音が無効になった（取り直すと「この機能はこのプロジェクトでは使えません」の表示に変わる）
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
