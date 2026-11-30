import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { usePeriodFilter } from '../../../src/components/filters/usePeriodFilter';
import {
  customRange,
  defaultCustomDates,
  lastMonthRange,
  thisMonthRange,
} from '../../../src/services/period/period';

describe('usePeriodFilter', () => {
  it('最初の期間の選び方と、選択肢（渡した順・表示の文言）を返す', () => {
    const { result } = renderHook(() =>
      usePeriodFilter(['all', 'thisMonth', 'lastMonth', 'custom'], 'all'),
    );

    const { filter } = result.current;
    expect(filter.value).toBe('all');
    expect(filter.options).toEqual([
      { value: 'all', label: 'すべて' },
      { value: 'thisMonth', label: '今月' },
      { value: 'lastMonth', label: '先月' },
      { value: 'custom', label: '期間を指定' },
    ]);
    expect(filter.showDates).toBe(false);
    expect(filter.startDateError).toBeNull();
    expect(filter.endDateError).toBeNull();
    // 「すべて」は期間を送らない
    expect(result.current.result).toEqual({ ok: true, range: null });
  });

  it('今月・先月の期間を作る', () => {
    const { result } = renderHook(() =>
      usePeriodFilter(['thisMonth', 'lastMonth', 'custom'], 'thisMonth'),
    );
    expect(result.current.result).toEqual({ ok: true, range: thisMonthRange(new Date()) });

    act(() => result.current.filter.onChange('lastMonth'));

    expect(result.current.filter.value).toBe('lastMonth');
    expect(result.current.result).toEqual({ ok: true, range: lastMonthRange(new Date()) });
  });

  it('「期間を指定」を初めて選んだときは、今月の初めの日から今日までを入れ、日付の入力欄を出す', () => {
    const { result } = renderHook(() => usePeriodFilter(['thisMonth', 'custom'], 'thisMonth'));

    act(() => result.current.filter.onChange('custom'));

    const dates = defaultCustomDates(new Date());
    expect(result.current.filter.showDates).toBe(true);
    expect(result.current.filter.startDate).toBe(dates.startDate);
    expect(result.current.filter.endDate).toBe(dates.endDate);
    expect(result.current.result).toEqual(customRange(dates.startDate, dates.endDate));
  });

  it('入力した日付は、ほかの期間を選んで戻しても残す（既定の日付で上書きしない）', () => {
    const { result } = renderHook(() => usePeriodFilter(['thisMonth', 'custom'], 'custom'));

    act(() => {
      result.current.filter.onStartDateChange('2026-10-01');
      result.current.filter.onEndDateChange('2026-10-31');
    });
    act(() => result.current.filter.onChange('thisMonth'));
    act(() => result.current.filter.onChange('custom'));

    expect(result.current.filter.startDate).toBe('2026-10-01');
    expect(result.current.filter.endDate).toBe('2026-10-31');
    expect(result.current.result).toEqual(customRange('2026-10-01', '2026-10-31'));
  });

  it('期間の入力にエラーがあるときは、入力欄ごとのエラーを返す', () => {
    const { result } = renderHook(() => usePeriodFilter(['custom'], 'custom'));

    // 最初から「期間を指定」のときは、日付は空
    expect(result.current.filter.startDateError).toBe('始まりの日付を入れてください');
    expect(result.current.filter.endDateError).toBe('終わりの日付を入れてください');
    expect(result.current.result.ok).toBe(false);

    act(() => {
      result.current.filter.onStartDateChange('2026-11-02');
      result.current.filter.onEndDateChange('2026-11-01');
    });

    expect(result.current.filter.startDateError).toBeNull();
    expect(result.current.filter.endDateError).toBe(
      '終わりの日付は、始まりの日付と同じかあとにしてください',
    );
  });
});
