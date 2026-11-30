import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import FilterSelectView, {
  type SelectFilter,
} from '../../../src/components/filters/FilterSelectView';

function selectFilter(patch: Partial<SelectFilter> = {}): SelectFilter {
  return {
    value: '',
    options: [
      { value: '', label: 'すべて' },
      { value: '1', label: '選択肢1' },
    ],
    onChange: vi.fn(),
    ...patch,
  };
}

describe('FilterSelectView', () => {
  it('ラベル付きの選択欄に、値と選択肢を出す', () => {
    render(<FilterSelectView label="ユーザー" filter={selectFilter({ value: '1' })} />);

    const select = screen.getByLabelText('ユーザー');
    expect(select).toHaveValue('1');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'すべて',
      '選択肢1',
    ]);
  });

  it('選ぶと、選んだ値で onChange を呼ぶ', async () => {
    const filter = selectFilter();
    render(<FilterSelectView label="ユーザー" filter={filter} />);

    await userEvent.selectOptions(screen.getByLabelText('ユーザー'), '1');

    expect(filter.onChange).toHaveBeenCalledWith('1');
  });
});
