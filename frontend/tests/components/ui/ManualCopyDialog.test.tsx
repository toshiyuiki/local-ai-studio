import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ManualCopyDialog from '../../../src/components/ui/ManualCopyDialog';

const TEXT = '# Forma の説明\nmug = cyl(0.04, 0.1)';

function renderDialog() {
  const onClose = vi.fn();
  render(<ManualCopyDialog text={TEXT} onClose={onClose} />);
  return { onClose, user: userEvent.setup() };
}

/** 入力欄の文がすべて選ばれているか */
function isAllSelected(textarea: HTMLTextAreaElement) {
  return textarea.selectionStart === 0 && textarea.selectionEnd === textarea.value.length;
}

describe('ManualCopyDialog', () => {
  it('見出し・説明・写す文を出し、開いたときに文をすべて選ぶ', () => {
    renderDialog();

    expect(screen.getByRole('dialog', { name: '手でコピーしてください' })).toBeInTheDocument();
    expect(screen.getByText(/Ctrl\+C（Mac は\s*⌘\+C）でコピーしてください/)).toBeInTheDocument();
    const textarea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'コピーする文' });
    expect(textarea).toHaveValue(TEXT);
    expect(textarea).toHaveAttribute('readonly');
    expect(textarea).toHaveFocus();
    expect(isAllSelected(textarea)).toBe(true);
  });

  it('入力欄を押したときも、すべて選ぶ', async () => {
    const { user } = renderDialog();
    const textarea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'コピーする文' });
    textarea.setSelectionRange(0, 0);

    await user.click(textarea);

    expect(isAllSelected(textarea)).toBe(true);
  });

  it('「閉じる」・Esc キーで onClose が呼ばれる', async () => {
    const { onClose, user } = renderDialog();

    await user.click(screen.getByRole('button', { name: '閉じる' }));
    await user.keyboard('{Escape}');

    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
