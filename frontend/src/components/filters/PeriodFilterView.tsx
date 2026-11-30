import TextField from '../ui/TextField';
import FilterSelectView, { type SelectFilter } from './FilterSelectView';

/** 期間の絞り込み（期間の選び方の選択欄と、「期間を指定」の日付の入力欄） */
export type PeriodFilter = SelectFilter & {
  /** 「期間を指定」のときに、始まりと終わりの日付の入力欄を出す */
  showDates: boolean;
  startDate: string;
  endDate: string;
  startDateError: string | null;
  endDateError: string | null;
  onStartDateChange: (value: string) => void;
  onEndDateChange: (value: string) => void;
};

// 期間の絞り込み（利用状況・操作ログの画面で共通に使う。15_screen_usage_audit.md）。
// 絞り込みの並び（filter-bar）の中に置く
export default function PeriodFilterView({ period }: { period: PeriodFilter }) {
  return (
    <>
      <FilterSelectView label="期間" filter={period} />
      {period.showDates && (
        <>
          <TextField
            label="始まりの日"
            type="date"
            value={period.startDate}
            error={period.startDateError}
            onChange={(e) => period.onStartDateChange(e.target.value)}
          />
          <TextField
            label="終わりの日"
            type="date"
            value={period.endDate}
            error={period.endDateError}
            onChange={(e) => period.onEndDateChange(e.target.value)}
          />
        </>
      )}
    </>
  );
}
