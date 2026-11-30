import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  formatElapsed,
  generationStatusText,
  generationSummary,
  hasInProgressGenerations,
  hasRunningGenerations,
  previewPrompt,
  toCreateErrorAction,
  toGenerationItem,
  toOperationErrorMessage,
} from '../../../src/pages/images/imageGenerationList';
import {
  LORA_LCM,
  LORA_STYLE,
  imageGeneration,
  queuedGeneration,
  runningGeneration,
} from '../../helpers/imageFixtures';

const STARTED = '2026-11-20T10:00:05Z';
const STARTED_MS = new Date(STARTED).getTime();

describe('imageGenerationList', () => {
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

  it('プロンプトは先頭 100 文字。超えたら「…」', () => {
    expect(previewPrompt('a'.repeat(100))).toBe('a'.repeat(100));
    expect(previewPrompt('a'.repeat(101))).toBe(`${'a'.repeat(100)}…`);
    expect(previewPrompt('😀'.repeat(101))).toBe(`${'😀'.repeat(100)}…`);
  });

  it('設定の要約（モデル・LoRA と強さ・サイズ・サンプラーとステップ・CFG・シード・枚数）', () => {
    expect(
      generationSummary(
        imageGeneration({
          loras: [
            { name: LORA_LCM, strength: 1 },
            { name: LORA_STYLE, strength: 0.5 },
          ],
          width: 512,
          height: 768,
          batch_size: 2,
        }),
      ),
    ).toBe(
      'v1-5-pruned-emaonly-fp16.safetensors / LoRA：lcm-lora-sdv1-5.safetensors（1.0）、style.safetensors（0.5） / 512×768 / lcm・4 ステップ / CFG 1.5 / シード 42 / 2枚',
    );
    expect(generationSummary(imageGeneration({ loras: [] }))).toContain('LoRA なし');
  });

  it('一覧の1件：完了なら画像を index の順に並べ、操作は状態で決まる', () => {
    const completed = toGenerationItem(
      imageGeneration({
        images: [
          { id: 102, index: 1 },
          { id: 101, index: 0 },
        ],
      }),
      1,
      0,
    );
    expect(completed.images).toEqual([
      {
        id: 101,
        src: '/api/projects/1/generated-images/101',
        alt: 'a cute cat sitting on a desk, illustration',
      },
      {
        id: 102,
        src: '/api/projects/1/generated-images/102',
        alt: 'a cute cat sitting on a desk, illustration',
      },
    ]);
    expect([completed.canCancel, completed.canReuse]).toEqual([false, true]);

    const queued = toGenerationItem(queuedGeneration(), 1, 0);
    expect(queued.images).toEqual([]);
    expect([queued.canCancel, queued.canReuse]).toEqual([true, false]);
    const running = toGenerationItem(runningGeneration(), 1, 0);
    expect([running.canCancel, running.canReuse]).toEqual([true, false]);
    for (const status of ['error', 'canceled'] as const) {
      const item = toGenerationItem(imageGeneration({ status, images: [] }), 1, 0);
      expect([item.canCancel, item.canReuse]).toEqual([false, true]);
    }
  });

  it('状態の文字の色：待ち・生成中は warning、完了は success、失敗は danger、取り消しは色なし', () => {
    expect(toGenerationItem(queuedGeneration(), 1, 0).statusTone).toBe('warning');
    expect(toGenerationItem(runningGeneration(), 1, 0).statusTone).toBe('warning');
    const tone = (status: 'completed' | 'error' | 'canceled') =>
      toGenerationItem(imageGeneration({ status, images: [] }), 1, 0).statusTone;
    expect(tone('completed')).toBe('success');
    expect(tone('error')).toBe('danger');
    expect(tone('canceled')).toBeNull();
  });

  describe('送信のエラー', () => {
    it('400：API のメッセージを出し、プロジェクトの情報を取り直す', () => {
      expect(
        toCreateErrorAction(
          new ApiError(400, 'x', { detail: 'このモデルはこのプロジェクトでは使えません' }),
        ),
      ).toEqual({ message: 'このモデルはこのプロジェクトでは使えません', refetchProject: true });
    });

    it('403：プロジェクトの情報を取り直す', () => {
      expect(toCreateErrorAction(new ApiError(403, 'x', {})).refetchProject).toBe(true);
    });

    it('409：API のメッセージを出す', () => {
      expect(
        toCreateErrorAction(
          new ApiError(409, 'x', { detail: '生成の待ちは 3 件までです。終わるまで待ってください' }),
        ),
      ).toEqual({
        message: '生成の待ちは 3 件までです。終わるまで待ってください',
        refetchProject: false,
      });
    });

    it('そのほか：エラー番号。サーバーに届かないとき', () => {
      expect(toCreateErrorAction(new ApiError(500, 'x')).message).toBe(
        '生成を始められませんでした（500）',
      );
      expect(toCreateErrorAction(new TypeError('Failed to fetch')).message).toBe(
        '生成を始められませんでした（サーバーに接続できませんでした）',
      );
      expect(toCreateErrorAction(new ApiError(401, 'x')).message).toBeNull();
    });
  });

  it('取り消し・削除のエラーの文言', () => {
    expect(
      toOperationErrorMessage(
        new ApiError(409, 'x', { detail: '待ち・生成中の生成だけ取り消せます' }),
        '取り消し',
      ),
    ).toBe('待ち・生成中の生成だけ取り消せます');
    expect(toOperationErrorMessage(new ApiError(500, 'x'), '削除')).toBe(
      '削除できませんでした（500）',
    );
    expect(toOperationErrorMessage(new TypeError('x'), '削除')).toBe(
      '削除できませんでした（サーバーに接続できませんでした）',
    );
    expect(toOperationErrorMessage(new ApiError(401, 'x'), '削除')).toBeNull();
  });
});
