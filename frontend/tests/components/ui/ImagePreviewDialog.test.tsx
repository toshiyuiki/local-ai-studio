import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ImagePreviewDialog from '../../../src/components/ui/ImagePreviewDialog';

describe('ImagePreviewDialog', () => {
  it('見出しと中身と「閉じる」（控えめなボタン）を出し、押すと onClose が呼ばれる', async () => {
    const onClose = vi.fn();
    render(
      <ImagePreviewDialog title="cat.png" onClose={onClose}>
        <img src="/original/1" alt="cat.png" />
      </ImagePreviewDialog>,
    );

    const dialog = screen.getByRole('dialog', { name: 'cat.png' });
    expect(within(dialog).getByRole('img', { name: 'cat.png' })).toHaveAttribute(
      'src',
      '/original/1',
    );
    const close = within(dialog).getByRole('button', { name: '閉じる' });
    expect(close).toHaveClass('button--ghost');

    await userEvent.setup().click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
