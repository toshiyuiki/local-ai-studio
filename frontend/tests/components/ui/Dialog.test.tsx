import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Dialog from '../../../src/components/ui/Dialog';

describe('Dialog', () => {
  it('role="dialog"・aria-modal・見出しを持ち、最初の入力欄に移る', () => {
    render(
      <Dialog title="ユーザーを追加" onClose={vi.fn()}>
        <button type="button">ボタン</button>
        <input aria-label="ログイン ID" />
      </Dialog>,
    );

    const dialog = screen.getByRole('dialog', { name: 'ユーザーを追加' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('heading', { name: 'ユーザーを追加' })).toBeInTheDocument();
    expect(screen.getByLabelText('ログイン ID')).toHaveFocus();
  });

  it('入力欄がないときは、最初のボタンに移る', () => {
    render(
      <Dialog title="確認" onClose={vi.fn()}>
        <button type="button">キャンセル</button>
        <button type="button">実行</button>
      </Dialog>,
    );

    expect(screen.getByRole('button', { name: 'キャンセル' })).toHaveFocus();
  });

  it('Esc キーで onClose が呼ばれる。背景を押しても呼ばれない', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    const { container } = render(
      <Dialog title="確認" onClose={onClose}>
        <p>本文</p>
      </Dialog>,
    );

    const backdrop = container.querySelector('.dialog-backdrop');
    if (!backdrop) throw new Error('背景が見つかりません');
    await user.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
