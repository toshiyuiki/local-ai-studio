import { describe, expect, it } from 'vitest';
import {
  GENERATIONS_POLL_INTERVAL_MS,
  formatElapsed,
  generationStatusText,
  generationsRefetchInterval,
  hasInProgressGenerations,
  hasRunningGenerations,
  previewPrompt,
} from '../../../src/services/generations/generationStatus';
import { imageGeneration, queuedGeneration, runningGeneration } from '../../helpers/imageFixtures';

// 画像生成と効果音で共通の、状態の表示・経過時間・取り直すかの判定（生成の値は画像生成の形で作る）
// （refactor/10 で tests/pages/images/imageGenerationList.test.ts から移した）

const STARTED = '2026-11-20T10:00:05Z';
const STARTED_MS = new Date(STARTED).getTime();

describe('generations/generationStatus', () => {
  describe('状態の表示', () => {
    it('待ち：前の件数。0 なら「次に始まります」', () => {
      expect(generationStatusText(queuedGeneration({ queue_position: 2 }), 0)).toBe(
        '待ち（前に2件）',
      );
      expect(generationStatusText(queuedGeneration({ queue_position: 0 }), 0)).toBe(
        '待ち（次に始まります）',
      );
    });

    it('生成中：始めてからの秒数', () => {
      expect(
        generationStatusText(runningGeneration({ started_at: STARTED }), STARTED_MS + 38_900),
      ).toBe('生成中（38秒）');
    });

    it('完了・失敗（理由）・取り消し', () => {
      expect(generationStatusText(imageGeneration(), 0)).toBe('完了');
      expect(
        generationStatusText(
          imageGeneration({ status: 'error', error_message: 'ComfyUI に接続できません' }),
          0,
        ),
      ).toBe('失敗しました：ComfyUI に接続できません');
      expect(generationStatusText(imageGeneration({ status: 'canceled' }), 0)).toBe(
        '取り消しました',
      );
    });
  });

  it('経過時間は切り捨てた秒数。時計のずれで負になるときは 0 秒', () => {
    expect(formatElapsed(STARTED, STARTED_MS)).toBe('0秒');
    expect(formatElapsed(STARTED, STARTED_MS + 125_000)).toBe('125秒');
    expect(formatElapsed(STARTED, STARTED_MS - 3000)).toBe('0秒');
  });

  it('待ち・生成中・生成中だけの判定', () => {
    expect(hasInProgressGenerations([imageGeneration(), queuedGeneration()])).toBe(true);
    expect(hasInProgressGenerations([imageGeneration()])).toBe(false);
    expect(hasInProgressGenerations(undefined)).toBe(false);
    expect(hasRunningGenerations([queuedGeneration()])).toBe(false);
    expect(hasRunningGenerations([runningGeneration()])).toBe(true);
  });

  it('取り直す間隔：待ち・生成中がある間は 2 秒。すべて終わった・読み込みのエラーの間は止める', () => {
    expect(generationsRefetchInterval({ status: 'success', data: [queuedGeneration()] })).toBe(
      GENERATIONS_POLL_INTERVAL_MS,
    );
    expect(generationsRefetchInterval({ status: 'success', data: [imageGeneration()] })).toBe(
      false,
    );
    expect(generationsRefetchInterval({ status: 'pending', data: undefined })).toBe(false);
    expect(generationsRefetchInterval({ status: 'error', data: [runningGeneration()] })).toBe(
      false,
    );
  });

  it('プロンプトは先頭 100 文字。超えたら「…」', () => {
    expect(previewPrompt('a'.repeat(100))).toBe('a'.repeat(100));
    expect(previewPrompt('a'.repeat(101))).toBe(`${'a'.repeat(100)}…`);
    expect(previewPrompt('😀'.repeat(101))).toBe(`${'😀'.repeat(100)}…`);
  });
});
