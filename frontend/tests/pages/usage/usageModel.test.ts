import { describe, expect, it } from 'vitest';
import {
  formatCount,
  formatImages,
  formatTokens,
  TOKEN_COUNT_NOTE,
  toUsageTable,
  USAGE_PERIOD_KINDS,
} from '../../../src/pages/usage/usageModel';
import { EMPTY_USAGE_REPORT, USAGE_REPORT, USAGE_ROW } from '../../helpers/usageFixtures';

describe('usageModel', () => {
  it('数を3桁ごとに「,」で区切る', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1000)).toBe('1,000');
    expect(formatCount(1234567)).toBe('1,234,567');
  });

  it('トークン数は「入力 5,400 / 出力 2,100」の形', () => {
    expect(formatTokens(5400, 2100)).toBe('入力 5,400 / 出力 2,100');
    expect(formatTokens(0, 0)).toBe('入力 0 / 出力 0');
  });

  it('画像は「4 回（6 枚）」の形（3桁の区切りも付ける）', () => {
    expect(formatImages(4, 6)).toBe('4 回（6 枚）');
    expect(formatImages(1200, 4800)).toBe('1,200 回（4,800 枚）');
  });

  it('応答から表の行と合計の行を作る（ユーザーは「表示名（ログイン ID）」）', () => {
    const report = {
      rows: [USAGE_ROW, { ...USAGE_ROW, user_id: 3, login_id: 'hanako', display_name: '花子' }],
      total: {
        chat_messages: 1200,
        rag_messages: 6,
        prompt_tokens: 10800,
        completion_tokens: 4200,
        image_generations: 8,
        images: 12,
      },
    };

    expect(toUsageTable(report)).toEqual({
      rows: [
        {
          key: '1-2',
          project: 'サンプルプロジェクト',
          user: '山田太郎（taro）',
          chat: '12',
          rag: '3',
          tokens: '入力 5,400 / 出力 2,100',
          images: '4 回（6 枚）',
        },
        expect.objectContaining({ key: '1-3', user: '花子（hanako）' }),
      ],
      // 合計の行は、応答の total をそのまま使う
      total: {
        key: 'total',
        project: '合計',
        user: '',
        chat: '1,200',
        rag: '6',
        tokens: '入力 10,800 / 出力 4,200',
        images: '8 回（12 枚）',
      },
    });
  });

  it('行がないときは、合計の行を作らない', () => {
    expect(toUsageTable(EMPTY_USAGE_REPORT)).toEqual({ rows: [], total: null });
    expect(toUsageTable(USAGE_REPORT).total).not.toBeNull();
  });

  it('期間の選択肢は「今月」「先月」「期間を指定」（「すべて」はない）', () => {
    expect(USAGE_PERIOD_KINDS).toEqual(['thisMonth', 'lastMonth', 'custom']);
  });

  it('トークン数の注記', () => {
    expect(TOKEN_COUNT_NOTE).toBe('トークン数は 2026-11-21 より前の分は数えていません');
  });
});
