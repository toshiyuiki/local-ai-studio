import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import SaveButton from '../../../src/components/ui/SaveButton';

describe('SaveButton', () => {
  it('「保存する」の主ボタン（type="submit"）', () => {
    render(<SaveButton saving={false} disabled={false} />);

    const button = screen.getByRole('button', { name: '保存する' });
    expect(button).toHaveAttribute('type', 'submit');
    expect(button).toHaveClass('button--primary');
    expect(button).toBeEnabled();
  });

  it('送信中は「保存中…」、disabled なら押せない', () => {
    render(<SaveButton saving disabled />);

    expect(screen.getByRole('button', { name: '保存中…' })).toBeDisabled();
  });
});
