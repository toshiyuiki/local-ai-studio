import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ConfirmDialog, { type ConfirmDialogProps } from '../../../src/components/ui/ConfirmDialog';

function renderDialog(overrides: Partial<ConfirmDialogProps> = {}) {
  const props: ConfirmDialogProps = {
    title: 'ユーザーを無効にする',
    message: '山田さんを無効にします',
    confirmLabel: '無効にする',
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
  render(<ConfirmDialog {...props} />);
  return { props, user: userEvent.setup() };
}

describe('ConfirmDialog', () => {
  it('文言とボタンを表示し、「キャンセル」に移る', () => {
    renderDialog();

    expect(screen.getByRole('dialog', { name: 'ユーザーを無効にする' })).toBeInTheDocument();
    expect(screen.getByText('山田さんを無効にします')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'キャンセル' })).toHaveFocus();
  });

  it('実行するボタンで onConfirm、キャンセル・Esc キーで onCancel が呼ばれる', async () => {
    const { props, user } = renderDialog();

    await user.click(screen.getByRole('button', { name: '無効にする' }));
    expect(props.onConfirm).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'キャンセル' }));
    await user.keyboard('{Escape}');
    expect(props.onCancel).toHaveBeenCalledTimes(2);
  });

  it('実行中はボタンを押せない', () => {
    renderDialog({ busy: true });

    expect(screen.getByRole('button', { name: '無効にする' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'キャンセル' })).toBeDisabled();
  });

  it('キャンセルは控えめなボタン。実行するボタンは主ボタン、danger のときは削除のボタンの見た目', () => {
    const { unmount } = render(
      <ConfirmDialog
        title="確認"
        message="文言"
        confirmLabel="再設定する"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'キャンセル' })).toHaveClass('button--ghost');
    expect(screen.getByRole('button', { name: '再設定する' })).toHaveClass('button--primary');
    unmount();

    renderDialog({ danger: true });
    const confirm = screen.getByRole('button', { name: '無効にする' });
    expect(confirm).toHaveClass('button--danger');
    expect(confirm).not.toHaveClass('button--primary');
  });
});
