import { describe, expect, it } from 'vitest';
import {
  customRange,
  defaultCustomDates,
  lastMonthRange,
  thisMonthRange,
  toDateInputValue,
  toPeriodRange,
} from '../../../src/services/period/period';

// タイムゾーンに依存しないように、期待する値もブラウザのタイムゾーンの日時（new Date(年, 月, 日)）から作る
function local(year: number, month: number, day: number): string {
  return new Date(year, month - 1, day).toISOString();
}

describe('period', () => {
  describe('今月', () => {
    it('今月の初めの 0 時から、来月の初めの 0 時まで', () => {
      expect(thisMonthRange(new Date(2026, 10, 21, 15, 30))).toEqual({
        from: local(2026, 11, 1),
        to: local(2026, 12, 1),
      });
    });

    it('月の境目：月の初めの 0 時は今月、月の終わりの日の最後は同じ月', () => {
      expect(thisMonthRange(new Date(2026, 10, 1, 0, 0, 0))).toEqual({
        from: local(2026, 11, 1),
        to: local(2026, 12, 1),
      });
      expect(thisMonthRange(new Date(2026, 9, 31, 23, 59, 59))).toEqual({
        from: local(2026, 10, 1),
        to: local(2026, 11, 1),
      });
    });

    it('12月は、次の年の1月の初めまで', () => {
      expect(thisMonthRange(new Date(2026, 11, 15))).toEqual({
        from: local(2026, 12, 1),
        to: local(2027, 1, 1),
      });
    });
  });

  describe('先月', () => {
    it('先月の初めの 0 時から、今月の初めの 0 時まで', () => {
      expect(lastMonthRange(new Date(2026, 10, 21))).toEqual({
        from: local(2026, 10, 1),
        to: local(2026, 11, 1),
      });
    });

    it('1月は、前の年の12月（年をまたぐ）', () => {
      expect(lastMonthRange(new Date(2027, 0, 5))).toEqual({
        from: local(2026, 12, 1),
        to: local(2027, 1, 1),
      });
    });
  });

  describe('期間を指定', () => {
    it('to は終わりの日の翌日の 0 時（終わりの日を含む）', () => {
      expect(customRange('2026-11-01', '2026-11-10')).toEqual({
        ok: true,
        range: { from: local(2026, 11, 1), to: local(2026, 11, 11) },
      });
    });

    it('終わりの日が月末・年末なら、翌日は次の月・次の年', () => {
      expect(customRange('2026-11-01', '2026-11-30')).toEqual({
        ok: true,
        range: { from: local(2026, 11, 1), to: local(2026, 12, 1) },
      });
      expect(customRange('2026-12-01', '2026-12-31')).toEqual({
        ok: true,
        range: { from: local(2026, 12, 1), to: local(2027, 1, 1) },
      });
    });

    it('始まりと終わりが同じ日なら、その1日', () => {
      expect(customRange('2026-11-21', '2026-11-21')).toEqual({
        ok: true,
        range: { from: local(2026, 11, 21), to: local(2026, 11, 22) },
      });
    });

    it('日付がない・正しくないときは、入力欄ごとのエラー', () => {
      expect(customRange('', '')).toEqual({
        ok: false,
        errors: {
          startDate: '始まりの日付を入れてください',
          endDate: '終わりの日付を入れてください',
        },
      });
      expect(customRange('2026-02-30', '2026-03-01')).toEqual({
        ok: false,
        errors: { startDate: '始まりの日付を入れてください' },
      });
    });

    it('始まりが終わりよりあとならエラー', () => {
      expect(customRange('2026-11-02', '2026-11-01')).toEqual({
        ok: false,
        errors: { endDate: '終わりの日付は、始まりの日付と同じかあとにしてください' },
      });
    });

    it('400 日まではよく、400 日より長いとエラー（始まりと終わりの日を含めて数える）', () => {
      // 2026-01-01 から 2027-02-04 までで 400 日
      expect(customRange('2026-01-01', '2027-02-04').ok).toBe(true);
      expect(customRange('2026-01-01', '2027-02-05')).toEqual({
        ok: false,
        errors: { endDate: '期間は 400 日以内にしてください' },
      });
    });
  });

  describe('toPeriodRange', () => {
    const now = new Date(2026, 10, 21);
    const dates = { startDate: '2026-10-01', endDate: '2026-10-31' };

    it('「すべて」は期間を送らない', () => {
      expect(toPeriodRange({ kind: 'all', ...dates }, now)).toEqual({ ok: true, range: null });
    });

    it('選び方ごとに期間を作る（今月・先月は今の日時から、期間を指定は入力から）', () => {
      expect(toPeriodRange({ kind: 'thisMonth', ...dates }, now)).toEqual({
        ok: true,
        range: thisMonthRange(now),
      });
      expect(toPeriodRange({ kind: 'lastMonth', ...dates }, now)).toEqual({
        ok: true,
        range: lastMonthRange(now),
      });
      expect(toPeriodRange({ kind: 'custom', ...dates }, now)).toEqual({
        ok: true,
        range: { from: local(2026, 10, 1), to: local(2026, 11, 1) },
      });
    });
  });

  it('期間を指定の最初の日付は、今月の初めの日から今日まで', () => {
    expect(defaultCustomDates(new Date(2026, 10, 21, 9))).toEqual({
      startDate: '2026-11-01',
      endDate: '2026-11-21',
    });
    expect(toDateInputValue(new Date(2027, 0, 5))).toBe('2027-01-05');
  });
});
