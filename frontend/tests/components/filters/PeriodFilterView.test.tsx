import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import PeriodFilterView, {
  type PeriodFilter,
} from '../../../src/components/filters/PeriodFilterView';

function periodFilter(patch: Partial<PeriodFilter> = {}): PeriodFilter {
  return {
    value: 'thisMonth',
    options: [
      { value: 'thisMonth', label: '今月' },
      { value: 'custom', label: '期間を指定' },
    ],
    onChange: vi.fn(),
    showDates: false,
    startDate: '',
    endDate: '',
    startDateError: null,
    endDateError: null,
    onStartDateChange: vi.fn(),
    onEndDateChange: vi.fn(),
    ...patch,
  };
}

describe('PeriodFilterView', () => {
  it('期間の選択欄を出し、日付の入力欄は「期間を指定」のときだけ出す', () => {
    render(<PeriodFilterView period={periodFilter()} />);

    expect(screen.getByLabelText('期間')).toHaveValue('thisMonth');
    expect(screen.queryByLabelText('始まりの日')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('終わりの日')).not.toBeInTheDocument();
  });

  it('期間を選ぶと onChange を呼ぶ', async () => {
    const period = periodFilter();
    render(<PeriodFilterView period={period} />);

    await userEvent.selectOptions(screen.getByLabelText('期間'), 'custom');

    expect(period.onChange).toHaveBeenCalledWith('custom');
  });

  it('「期間を指定」では日付の入力欄とエラーを出し、入力すると onStartDateChange・onEndDateChange を呼ぶ', () => {
    const period = periodFilter({
      value: 'custom',
      showDates: true,
      startDate: '2026-11-02',
      endDate: '2026-11-01',
      startDateError: null,
      endDateError: '終わりの日付は、始まりの日付と同じかあとにしてください',
    });
    render(<PeriodFilterView period={period} />);

    expect(screen.getByLabelText('始まりの日')).toHaveValue('2026-11-02');
    expect(screen.getByLabelText('終わりの日')).toHaveValue('2026-11-01');
    expect(
      screen.getByText('終わりの日付は、始まりの日付と同じかあとにしてください'),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('始まりの日'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('終わりの日'), { target: { value: '2026-10-31' } });

    expect(period.onStartDateChange).toHaveBeenCalledWith('2026-10-01');
    expect(period.onEndDateChange).toHaveBeenCalledWith('2026-10-31');
  });
});
