import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  formatAudioSeconds,
  toCreateErrorAction,
  toVoiceGenerationItem,
  voiceFileName,
  voiceGenerationSummary,
} from '../../../src/pages/voice/voiceGenerationList';
import {
  queuedVoiceGeneration,
  runningVoiceGeneration,
  voiceGeneration,
} from '../../helpers/voiceFixtures';

const NOW = Date.parse('2026-12-05T01:00:10Z');

describe('voiceGenerationList', () => {
  it('設定の要約（声 / スタイル / 速さ / 強さ / 高さ。数は小数第 1 位まで）', () => {
    expect(
      voiceGenerationSummary({
        voice: 'jvnv-F1-jp',
        style: 'Happy',
        speed: 1,
        style_weight: 2.5,
        pitch: 0.9,
      }),
    ).toBe('jvnv-F1-jp / Happy / 速さ 1.0 / 強さ 2.5 / 高さ 0.9');
  });

  it('音の長さとファイル名', () => {
    expect(formatAudioSeconds(4.2)).toBe('4.2 秒');
    expect(formatAudioSeconds(3)).toBe('3.0 秒');
    expect(formatAudioSeconds(null)).toBeNull();
    expect(voiceFileName(12)).toBe('voice-12.flac');
  });

  it('完了した生成：音のアドレス・ファイル名・長さ、同じ設定で入力・削除', () => {
    expect(toVoiceGenerationItem(voiceGeneration(), 1, NOW)).toEqual({
      id: 12,
      status: 'completed',
      statusText: '完了',
      statusTone: 'success',
      text: '本日の会議は午後三時からです。',
      summary: 'jvnv-F1-jp / Happy / 速さ 1.0 / 強さ 1.0 / 高さ 1.0',
      // 日時は実行する環境のタイムゾーンで出す
      createdAt: expect.stringMatching(/^2026-12-05 \d\d:00$/),
      audio: {
        src: '/api/projects/1/voice-generations/12/audio',
        fileName: 'voice-12.flac',
        duration: '4.2 秒',
      },
      canCancel: false,
      canReuse: true,
    });
  });

  it('待ち・生成中：音はなく、取り消しだけ', () => {
    const queued = toVoiceGenerationItem(queuedVoiceGeneration({ queue_position: 2 }), 1, NOW);
    expect(queued).toMatchObject({
      statusText: '待ち（前に2件）',
      audio: null,
      canCancel: true,
      canReuse: false,
    });
    const running = toVoiceGenerationItem(runningVoiceGeneration(), 1, NOW);
    expect(running).toMatchObject({ statusText: '生成中（8秒）', audio: null, canCancel: true });
  });

  it('完了でも音の長さがなければ、長さは null（括弧を出さない）', () => {
    const item = toVoiceGenerationItem(voiceGeneration({ audio_seconds: null }), 1, NOW);
    expect(item.audio?.duration).toBeNull();
  });

  it('文章は先頭 100 文字（超えたら「…」）', () => {
    const item = toVoiceGenerationItem(voiceGeneration({ text: 'あ'.repeat(150) }), 1, NOW);
    expect(item.text).toBe(`${'あ'.repeat(100)}…`);
  });

  describe('作成のエラー', () => {
    it('400：API のメッセージを出し、声の一覧を取り直す', () => {
      expect(
        toCreateErrorAction(new ApiError(400, 'x', { detail: '声「x」が見つかりません' })),
      ).toEqual({ message: '声「x」が見つかりません', refetchProject: false, refetchVoices: true });
    });

    it('403：プロジェクトの情報を取り直す', () => {
      expect(
        toCreateErrorAction(
          new ApiError(403, 'x', { detail: 'この機能はこのプロジェクトでは使えません' }),
        ),
      ).toEqual({
        message: 'この機能はこのプロジェクトでは使えません',
        refetchProject: true,
        refetchVoices: false,
      });
    });

    it.each([
      [409, '生成の待ちは 3 件までです。終わるまで待ってください'],
      [503, 'ボイスのサービスに接続できません'],
    ])('%s：API のメッセージを出す', (status, detail) => {
      expect(toCreateErrorAction(new ApiError(status, 'x', { detail }))).toEqual({
        message: detail,
        refetchProject: false,
        refetchVoices: false,
      });
    });

    it('そのほか・通信のエラー・401', () => {
      expect(toCreateErrorAction(new ApiError(500, 'x')).message).toBe(
        '生成を始められませんでした（500）',
      );
      expect(toCreateErrorAction(new TypeError('Failed to fetch')).message).toBe(
        '生成を始められませんでした（サーバーに接続できませんでした）',
      );
      expect(toCreateErrorAction(new ApiError(401, 'x')).message).toBeNull();
    });
  });
});
