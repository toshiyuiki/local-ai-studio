import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import CheckboxField from '../../../src/components/ui/CheckboxField';

describe('CheckboxField', () => {
  it('ラベルでチェックボックスを探せ、押すと onChange が呼ばれる', async () => {
    const onChange = vi.fn();
    render(<CheckboxField label="チャット" checked={false} onChange={onChange} />);

    const checkbox = screen.getByRole('checkbox', { name: 'チャット' });
    expect(checkbox).not.toBeChecked();

    await userEvent.setup().click(checkbox);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
