import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  soundFileName,
  soundGenerationSummary,
  toCreateErrorAction,
  toSoundGenerationItem,
} from '../../../src/pages/sound/soundGenerationList';
import {
  queuedSoundGeneration,
  runningSoundGeneration,
  soundGeneration,
} from '../../helpers/soundFixtures';

const NOW = new Date('2026-12-05T01:00:43Z').getTime();

describe('sound/soundGenerationList', () => {
  it('設定の要約は「長さ / ステップ / シード」', () => {
    expect(soundGenerationSummary({ seconds: 0.5, steps: 25, seed: 42 })).toBe(
      '0.5 秒 / ステップ 25 / シード 42',
    );
  });

  it('ダウンロードのファイル名は sound-{id}.flac', () => {
    expect(soundFileName(7)).toBe('sound-7.flac');
  });

  it('完了した生成は、音のアドレスとファイル名を持ち、同じ設定で入力・削除ができる', () => {
    expect(toSoundGenerationItem(soundGeneration(), 1, NOW)).toEqual({
      id: 7,
      status: 'completed',
      statusText: '完了',
      statusTone: 'success',
      prompt: 'three knocks on a wooden door',
      summary: '3.0 秒 / ステップ 25 / シード 42',
      createdAt: expect.stringMatching(/^2026-12-05 \d\d:00$/),
      audio: { src: '/api/projects/1/sound-generations/7/audio', fileName: 'sound-7.flac' },
      canCancel: false,
      canReuse: true,
    });
  });

  it.each([
    [queuedSoundGeneration({ queue_position: 2 }), '待ち（前に2件）', 'warning', true],
    [runningSoundGeneration(), '生成中（38秒）', 'warning', true],
    [
      soundGeneration({
        status: 'error',
        audio_size: null,
        error_message: 'ComfyUI が止まりました',
      }),
      '失敗しました：ComfyUI が止まりました',
      'danger',
      false,
    ],
    [soundGeneration({ status: 'canceled', audio_size: null }), '取り消しました', null, false],
  ] as const)(
    '状態ごとの表示（%#）：音はなく、待ち・生成中だけ取り消せる',
    (generation, text, tone, cancel) => {
      const item = toSoundGenerationItem(generation, 1, NOW);
      expect(item.statusText).toBe(text);
      expect(item.statusTone).toBe(tone);
      expect(item.audio).toBeNull();
      expect(item.canCancel).toBe(cancel);
      expect(item.canReuse).toBe(!cancel);
    },
  );

  it('説明は先頭 100 文字（超えたら「…」）', () => {
    const item = toSoundGenerationItem(soundGeneration({ prompt: 'a'.repeat(101) }), 1, NOW);
    expect(item.prompt).toBe(`${'a'.repeat(100)}…`);
  });

  describe('送信のエラー', () => {
    it('403 はプロジェクトの情報を取り直す', () => {
      expect(
        toCreateErrorAction(
          new ApiError(403, 'x', { detail: 'この機能はこのプロジェクトでは使えません' }),
        ),
      ).toEqual({ message: 'この機能はこのプロジェクトでは使えません', refetchProject: true });
    });

    it('409 は API のメッセージ', () => {
      expect(
        toCreateErrorAction(
          new ApiError(409, 'x', { detail: '生成の待ちは 3 件までです。終わるまで待ってください' }),
        ),
      ).toEqual({
        message: '生成の待ちは 3 件までです。終わるまで待ってください',
        refetchProject: false,
      });
    });

    it('401 は何も出さない（ログイン画面へ移る）', () => {
      expect(toCreateErrorAction(new ApiError(401, 'x'))).toEqual({
        message: null,
        refetchProject: false,
      });
    });

    it('そのほか・通信のエラー', () => {
      expect(toCreateErrorAction(new ApiError(422, 'x')).message).toBe(
        '生成を始められませんでした（422）',
      );
      expect(toCreateErrorAction(new TypeError('Failed to fetch')).message).toBe(
        '生成を始められませんでした（サーバーに接続できませんでした）',
      );
    });
  });
});
