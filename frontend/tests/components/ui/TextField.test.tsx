import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import TextField from '../../../src/components/ui/TextField';

describe('TextField', () => {
  it('ラベルで入力欄を探せ、入力すると onChange が呼ばれる', async () => {
    const onChange = vi.fn();
    render(<TextField label="名前" name="name" value="" onChange={onChange} />);

    const input = screen.getByLabelText('名前');
    expect(input).toHaveAttribute('name', 'name');
    expect(input).not.toHaveAttribute('aria-invalid');

    await userEvent.setup().type(input, 'a');
    expect(onChange).toHaveBeenCalled();
  });

  it('エラーを渡すと、入力欄の近くに表示し、aria-invalid・aria-describedby を付ける', () => {
    render(<TextField label="名前" value="" onChange={vi.fn()} error="名前を入力してください" />);

    const input = screen.getByLabelText('名前');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('名前を入力してください');
  });
});
