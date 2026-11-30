import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import TextAreaField from '../../../src/components/ui/TextAreaField';

describe('TextAreaField', () => {
  it('ラベルで複数行の入力欄を探せ、入力すると onChange が呼ばれる', async () => {
    const onChange = vi.fn();
    render(<TextAreaField label="説明" value="" onChange={onChange} />);

    const textarea = screen.getByLabelText('説明');
    expect(textarea.tagName).toBe('TEXTAREA');

    await userEvent.setup().type(textarea, 'a');
    expect(onChange).toHaveBeenCalled();
  });

  it('エラーを渡すと、入力欄の近くに表示し、aria-invalid を付ける', () => {
    render(<TextAreaField label="説明" value="" onChange={vi.fn()} error="長すぎます" />);

    const textarea = screen.getByLabelText('説明');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(textarea).toHaveAccessibleDescription('長すぎます');
  });

  it('hideLabel のときは、ラベルを画面に出さず読み上げにだけ残す', () => {
    render(<TextAreaField label="説明" hideLabel value="" onChange={vi.fn()} />);

    expect(screen.getByLabelText('説明').tagName).toBe('TEXTAREA');
    expect(screen.getByText('説明')).toHaveClass('form-field__label', 'visually-hidden');
  });
});
