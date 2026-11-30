import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import SelectField from '../../../src/components/ui/SelectField';

const OPTIONS = [
  { value: 'user', label: '一般' },
  { value: 'admin', label: '管理者' },
];

describe('SelectField', () => {
  it('ラベルで選択欄を探せ、選択肢を表示し、選ぶと onChange が呼ばれる', async () => {
    const onChange = vi.fn();
    render(<SelectField label="ロール" options={OPTIONS} value="user" onChange={onChange} />);

    const select = screen.getByLabelText('ロール');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      '一般',
      '管理者',
    ]);

    await userEvent.setup().selectOptions(select, 'admin');
    expect(onChange).toHaveBeenCalled();
  });

  it('エラーを渡すと、aria-invalid と説明を付ける', () => {
    render(
      <SelectField
        label="ロール"
        options={OPTIONS}
        value=""
        onChange={vi.fn()}
        error="選んでください"
      />,
    );

    const select = screen.getByLabelText('ロール');
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select).toHaveAccessibleDescription('選んでください');
  });

  it('hideLabel のときは、ラベルを画面に出さず読み上げにだけ残す', () => {
    render(
      <SelectField label="ロール" hideLabel options={OPTIONS} value="user" onChange={vi.fn()} />,
    );

    expect(screen.getByLabelText('ロール').tagName).toBe('SELECT');
    expect(screen.getByText('ロール')).toHaveClass('form-field__label', 'visually-hidden');
  });
});
