import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import PasswordChangeView, {
  type PasswordChangeViewProps,
} from '../../../src/pages/password-change/PasswordChangeView';

function renderView(overrides: Partial<PasswordChangeViewProps> = {}) {
  const props: PasswordChangeViewProps = {
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
    submitting: false,
    message: null,
    onCurrentPasswordChange: vi.fn(),
    onNewPasswordChange: vi.fn(),
    onConfirmPasswordChange: vi.fn(),
    onSubmit: vi.fn(),
    ...overrides,
  };
  render(<PasswordChangeView {...props} />);
  return { props, user: userEvent.setup() };
}

describe('PasswordChangeView', () => {
  it('見出しと3つの入力欄を表示する。どれも伏せ字にする', () => {
    renderView({ currentPassword: 'a', newPassword: 'b', confirmPassword: 'c' });

    expect(screen.getByRole('heading', { level: 1, name: 'パスワードの変更' })).toBeInTheDocument();
    for (const [label, value] of [
      ['今のパスワード', 'a'],
      ['新しいパスワード', 'b'],
      ['新しいパスワード（確認）', 'c'],
    ]) {
      expect(screen.getByLabelText(label)).toHaveValue(value);
      expect(screen.getByLabelText(label)).toHaveAttribute('type', 'password');
    }
    expect(screen.getByRole('button', { name: '変更する' })).toBeEnabled();
  });

  it('入力すると、それぞれの関数が呼ばれる', async () => {
    const { props, user } = renderView();

    await user.type(screen.getByLabelText('今のパスワード'), 'a');
    await user.type(screen.getByLabelText('新しいパスワード'), 'b');
    await user.type(screen.getByLabelText('新しいパスワード（確認）'), 'c');

    expect(props.onCurrentPasswordChange).toHaveBeenCalledWith('a');
    expect(props.onNewPasswordChange).toHaveBeenCalledWith('b');
    expect(props.onConfirmPasswordChange).toHaveBeenCalledWith('c');
  });

  it('ボタンを押すと onSubmit が呼ばれる', async () => {
    const { props, user } = renderView();

    await user.click(screen.getByRole('button', { name: '変更する' }));

    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('送信中はボタンを押せない', () => {
    renderView({ submitting: true });
    expect(screen.getByRole('button', { name: '変更する' })).toBeDisabled();
  });

  it('エラーのメッセージは role="alert" で表示する', () => {
    renderView({ message: { kind: 'error', text: 'エラーです' } });
    expect(screen.getByRole('alert')).toHaveTextContent('エラーです');
  });

  it('成功のメッセージは role="status" で表示する', () => {
    renderView({ message: { kind: 'success', text: '変更しました' } });
    expect(screen.getByRole('status')).toHaveTextContent('変更しました');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
