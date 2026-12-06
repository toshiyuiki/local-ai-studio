import { ApiError } from '../../api/client';
import {
  GENERATION_STATUS_TONES,
  generationStatusText,
  isInProgress,
  previewPrompt,
} from '../../services/generations/generationStatus';
import { formatDateTime } from '../../services/text/dateTime';
import type { StatusTone } from '../../services/text/statusTone';
import { formatTenths } from '../../services/text/tenths';
import { voiceAudioUrl } from '../../services/voice/paths';
import type { VoiceGeneration } from '../../services/voice/types';

// ボイスの画面の生成の一覧の Model（1A_screen_voice.md の「3.」の「生成の一覧」）。
// 設定の要約、音の長さ、ダウンロードのファイル名、一覧の1件、送信のエラーの文言。
// 状態の表示・経過時間・取り直すかの判定は画像生成・効果音と共通（services/generations/generationStatus.ts）

/** 生成がないときの文言 */
export const EMPTY_GENERATIONS_MESSAGE = 'まだボイスを生成していません';

/** 削除の確認の文言 */
export const DELETE_CONFIRM_MESSAGE = 'この生成を削除します。音も聞けなくなります';

/** 完了した生成の音 */
export type VoiceAudioItem = {
  /** 音のアドレス（<audio> と <a download> で使う） */
  src: string;
  /** 保存するファイル名（<a download>） */
  fileName: string;
  /** 音の長さ（「4.2 秒」。長さがなければ null。完了の生成には必ずある） */
  duration: string | null;
};

/** 一覧の1件 */
export type VoiceGenerationItem = {
  id: number;
  status: VoiceGeneration['status'];
  /** 状態の表示（「待ち（前に2件）」「生成中（8秒）」「完了」など） */
  statusText: string;
  /** 状態の文字の色（待ち・生成中は warning、完了は success、失敗は danger、取り消しは null） */
  statusTone: StatusTone | null;
  /** 文章（先頭 100 文字。超えたら「…」） */
  text: string;
  /** 設定の要約（「jvnv-F1-jp / Happy / 速さ 1.0 / 強さ 1.0 / 高さ 1.0」） */
  summary: string;
  /** 作った日時（「2026-12-05 10:00」の形） */
  createdAt: string;
  /** 音（完了した生成だけ。ほかは null） */
  audio: VoiceAudioItem | null;
  /** 「取り消す」を出すか（待ち・生成中） */
  canCancel: boolean;
  /** 「同じ設定で入力」「削除」を出すか（完了・失敗・取り消した） */
  canReuse: boolean;
};

/** 設定の要約。数は小数第 1 位まで。例：「jvnv-F1-jp / Happy / 速さ 1.0 / 強さ 1.0 / 高さ 1.0」 */
export function voiceGenerationSummary(
  generation: Pick<VoiceGeneration, 'voice' | 'style' | 'speed' | 'style_weight' | 'pitch'>,
): string {
  return [
    generation.voice,
    generation.style,
    `速さ ${formatTenths(generation.speed)}`,
    `強さ ${formatTenths(generation.style_weight)}`,
    `高さ ${formatTenths(generation.pitch)}`,
  ].join(' / ');
}

/** 音の長さ（「4.2 秒」）。長さがないときは null */
export function formatAudioSeconds(seconds: number | null): string | null {
  return seconds === null ? null : `${formatTenths(seconds)} 秒`;
}

/** ダウンロードのファイル名（voice-{id}.flac） */
export function voiceFileName(generationId: number): string {
  return `voice-${generationId}.flac`;
}

/** 一覧の1件を作る */
export function toVoiceGenerationItem(
  generation: VoiceGeneration,
  projectId: number,
  now: number,
): VoiceGenerationItem {
  return {
    id: generation.id,
    status: generation.status,
    statusText: generationStatusText(generation, now),
    statusTone: GENERATION_STATUS_TONES[generation.status],
    text: previewPrompt(generation.text),
    summary: voiceGenerationSummary(generation),
    createdAt: formatDateTime(generation.created_at),
    audio:
      generation.status === 'completed'
        ? {
            src: voiceAudioUrl(projectId, generation.id),
            fileName: voiceFileName(generation.id),
            duration: formatAudioSeconds(generation.audio_seconds),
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
  /** プロジェクトの情報を取り直すか（ボイスの有効・無効が変わったため） */
  refetchProject: boolean;
  /** 声の一覧を取り直すか（声・スタイルがなかったため） */
  refetchVoices: boolean;
};

/**
 * 生成の作成のエラーを、画面ですることに変える（1A_screen_voice.md の「3.」の送信のエラー）。
 * 効果音と同じ扱いに、400（声・スタイルがない）と 503（voice に接続できない）を足したもの
 */
export function toCreateErrorAction(error: unknown): CreateErrorAction {
  const none = { refetchProject: false, refetchVoices: false };
  if (!(error instanceof ApiError)) {
    return { ...none, message: '生成を始められませんでした（サーバーに接続できませんでした）' };
  }
  switch (error.status) {
    case 400:
      // 声・スタイルがない（声のモデルが外された）。声の一覧を取り直す
      return {
        ...none,
        message: error.detail ?? '生成を始められませんでした（400）',
        refetchVoices: true,
      };
    case 403:
      // ボイスが無効になった（取り直すと「この機能はこのプロジェクトでは使えません」の表示に変わる）
      return { ...none, message: error.detail ?? null, refetchProject: true };
    case 409: // 待ちが 3 件
    case 503: // voice に接続できない
      return { ...none, message: error.detail ?? `生成を始められませんでした（${error.status}）` };
    case 401:
      // 期限切れ（api/client.ts がログイン画面へ移す）
      return { ...none, message: null };
    default:
      return { ...none, message: `生成を始められませんでした（${error.status}）` };
  }
}
