import { describe, expect, it } from 'vitest';
import { groupByDate } from '../../../src/services/conversation/historyGroups';

/** ブラウザのタイムゾーンの日時を ISO 8601 にする（月は 1 から） */
function at(year: number, month: number, day: number, hour = 0, minute = 0): string {
  return new Date(year, month - 1, day, hour, minute).toISOString();
}

type Item = { id: number; updatedAt: string };

/** 見出しと、そのまとまりの項目の ID・日時 */
function summarize(items: Item[], now: Date) {
  return groupByDate(items, (item) => item.updatedAt, now).map((group) => ({
    label: group.label,
    items: group.items.map(({ item, time }) => [item.id, time]),
  }));
}

describe('groupByDate', () => {
  // 2026-11-27 は金曜日（今週の月曜日は 11-23）
  const now = new Date(2026, 10, 27, 15, 30);

  it('今日・昨日・今週・今月・それより前（月ごと）に分け、見出しごとの日時の形にする', () => {
    const items: Item[] = [
      { id: 1, updatedAt: at(2026, 11, 27, 14, 2) },
      { id: 2, updatedAt: at(2026, 11, 27, 0, 0) },
      { id: 3, updatedAt: at(2026, 11, 26, 17, 15) },
      { id: 4, updatedAt: at(2026, 11, 23, 9, 5) },
      { id: 5, updatedAt: at(2026, 11, 22, 23, 59) },
      { id: 6, updatedAt: at(2026, 11, 3, 9, 21) },
      { id: 7, updatedAt: at(2026, 10, 28, 13, 0) },
      { id: 8, updatedAt: at(2026, 10, 1, 8, 0) },
      { id: 9, updatedAt: at(2025, 10, 28, 13, 0) },
    ];

    expect(summarize(items, now)).toEqual([
      {
        label: '今日',
        items: [
          [1, '14:02'],
          [2, '00:00'],
        ],
      },
      { label: '昨日', items: [[3, '11/26 17:15']] },
      { label: '今週', items: [[4, '11/23 09:05']] },
      {
        label: '今月',
        items: [
          [5, '11/22 23:59'],
          [6, '11/03 09:21'],
        ],
      },
      {
        label: '2026年10月',
        items: [
          [7, '10/28 13:00'],
          [8, '10/01 08:00'],
        ],
      },
      { label: '2025年10月', items: [[9, '2025/10/28']] },
    ]);
  });

  it('会話のない見出しは出さない', () => {
    const items: Item[] = [
      { id: 1, updatedAt: at(2026, 11, 27, 10, 0) },
      { id: 2, updatedAt: at(2026, 9, 1, 10, 0) },
    ];

    expect(summarize(items, now).map((group) => group.label)).toEqual(['今日', '2026年9月']);
    expect(summarize([], now)).toEqual([]);
  });

  it('今日が月曜日なら、日曜日の会話は「昨日」、土曜日の会話は「今月」に入る', () => {
    const monday = new Date(2026, 10, 23, 9, 0);
    const items: Item[] = [
      { id: 1, updatedAt: at(2026, 11, 22, 20, 0) },
      { id: 2, updatedAt: at(2026, 11, 21, 20, 0) },
    ];

    expect(summarize(items, monday)).toEqual([
      { label: '昨日', items: [[1, '11/22 20:00']] },
      { label: '今月', items: [[2, '11/21 20:00']] },
    ]);
  });

  it('月初めの週は、先月の日でも今週の月曜日より後なら「今週」に入る', () => {
    // 2026-12-02 は水曜日（今週の月曜日は 11-30）
    const wednesday = new Date(2026, 11, 2, 12, 0);
    const items: Item[] = [
      { id: 1, updatedAt: at(2026, 11, 30, 10, 0) },
      { id: 2, updatedAt: at(2026, 11, 29, 10, 0) },
    ];

    expect(summarize(items, wednesday)).toEqual([
      { label: '今週', items: [[1, '11/30 10:00']] },
      { label: '2026年11月', items: [[2, '11/29 10:00']] },
    ]);
  });

  it('日曜日は、その週の月曜日（6 日前）から「今週」に入る', () => {
    // 2026-11-29 は日曜日
    const sunday = new Date(2026, 10, 29, 12, 0);
    const items: Item[] = [
      { id: 1, updatedAt: at(2026, 11, 23, 0, 0) },
      { id: 2, updatedAt: at(2026, 11, 22, 23, 59) },
    ];

    expect(summarize(items, sunday).map((group) => group.label)).toEqual(['今週', '今月']);
  });

  it('年をまたぐ週：去年の 12 月でも今週の月曜日より後なら「今週」、それより前の去年の会話は年を付けた日付', () => {
    // 2027-01-02 は土曜日（今週の月曜日は 2026-12-28）
    const saturday = new Date(2027, 0, 2, 12, 0);
    const items: Item[] = [
      { id: 1, updatedAt: at(2026, 12, 28, 10, 0) },
      { id: 2, updatedAt: at(2026, 11, 15, 10, 0) },
    ];

    expect(summarize(items, saturday)).toEqual([
      { label: '今週', items: [[1, '12/28 10:00']] },
      { label: '2026年11月', items: [[2, '2026/11/15']] },
    ]);
  });

  it('同じ見出しの項目は、離れていても 1 つのまとまりにする', () => {
    const items: Item[] = [
      { id: 1, updatedAt: at(2026, 11, 27, 10, 0) },
      { id: 2, updatedAt: 'not-a-date' },
      { id: 3, updatedAt: at(2026, 11, 27, 9, 0) },
    ];

    expect(summarize(items, now)).toEqual([
      {
        label: '今日',
        items: [
          [1, '10:00'],
          [3, '09:00'],
        ],
      },
      { label: '日時が不明', items: [[2, '']] },
    ]);
  });

  it('未来の日時（時計のずれ）は「今日」、読めない日時は「日時が不明」に入れる', () => {
    const items: Item[] = [
      { id: 1, updatedAt: at(2026, 11, 28, 9, 0) },
      { id: 2, updatedAt: 'not-a-date' },
    ];

    expect(summarize(items, now)).toEqual([
      { label: '今日', items: [[1, '09:00']] },
      { label: '日時が不明', items: [[2, '']] },
    ]);
  });
});
