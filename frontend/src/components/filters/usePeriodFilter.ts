import { useState } from 'react';
import {
  defaultCustomDates,
  PERIOD_KIND_LABELS,
  toPeriodRange,
  type PeriodKind,
  type PeriodResult,
} from '../../services/period/period';
import type { PeriodFilter } from './PeriodFilterView';

// 期間の絞り込みの状態（15_screen_usage_audit.md の「2.」「3.」）。
// 利用状況・操作ログの Presenter で共通に使うフック（06_frontend_architecture.md の「4.」）
export function usePeriodFilter(
  /** 選択肢に出す期間の選び方（並びの順） */
  kinds: readonly PeriodKind[],
  /** 最初に選んでおく期間の選び方 */
  initialKind: PeriodKind,
): {
  /** 期間の計算の結果（API に送る from・to、または入力のエラー） */
  result: PeriodResult;
  /** View（PeriodFilterView）に渡す値と関数 */
  filter: PeriodFilter;
} {
  const [kind, setKind] = useState<PeriodKind>(initialKind);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // 期間は、絞り込みを変えるたびにブラウザのタイムゾーンで作る（今月・先月は月の境目なので、同じ月の中では変わらない）
  const result = toPeriodRange({ kind, startDate, endDate }, new Date());

  const handleKindChange = (value: string) => {
    const nextKind = value as PeriodKind;
    // 「期間を指定」を初めて選んだときは、今月の初めの日から今日までを入れておく
    if (nextKind === 'custom' && startDate === '' && endDate === '') {
      const dates = defaultCustomDates(new Date());
      setStartDate(dates.startDate);
      setEndDate(dates.endDate);
    }
    setKind(nextKind);
  };

  return {
    result,
    filter: {
      value: kind,
      options: kinds.map((option) => ({ value: option, label: PERIOD_KIND_LABELS[option] })),
      onChange: handleKindChange,
      showDates: kind === 'custom',
      startDate,
      endDate,
      startDateError: result.ok ? null : (result.errors.startDate ?? null),
      endDateError: result.ok ? null : (result.errors.endDate ?? null),
      onStartDateChange: setStartDate,
      onEndDateChange: setEndDate,
    },
  };
}
