import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import UserCreateDialogView, {
  type UserCreateDialogViewProps,
} from '../../../../src/pages/admin/users/UserCreateDialogView';

function renderView(overrides: Partial<UserCreateDialogViewProps> = {}) {
  const props: UserCreateDialogViewProps = {
    loginId: '',
    displayName: '',
    password: '',
    role: 'user',
    fieldErrors: {},
    errorMessage: null,
    submitting: false,
    onLoginIdChange: vi.fn(),
    onDisplayNameChange: vi.fn(),
    onPasswordChange: vi.fn(),
    onRoleChange: vi.fn(),
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
  render(<UserCreateDialogView {...props} />);
  return { props, user: userEvent.setup() };
}

describe('UserCreateDialogView', () => {
  it('ダイアログに入力欄を表示し、最初の入力欄に移る。パスワードは伏せ字', () => {
    renderView();

    expect(screen.getByRole('dialog', { name: 'ユーザーを追加' })).toBeInTheDocument();
    expect(screen.getByLabelText('ログイン ID')).toHaveFocus();
    expect(screen.getByLabelText('パスワード')).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('ロール')).toHaveValue('user');
  });

  it('入力・選択すると、props の関数が呼ばれる', async () => {
    const { props, user } = renderView();

    await user.type(screen.getByLabelText('ログイン ID'), 'a');
    await user.type(screen.getByLabelText('表示名'), 'b');
    await user.type(screen.getByLabelText('パスワード'), 'c');
    await user.selectOptions(screen.getByLabelText('ロール'), '管理者');

    expect(props.onLoginIdChange).toHaveBeenCalledWith('a');
    expect(props.onDisplayNameChange).toHaveBeenCalledWith('b');
    expect(props.onPasswordChange).toHaveBeenCalledWith('c');
    expect(props.onRoleChange).toHaveBeenCalledWith('admin');
  });

  it('「追加する」・Enter キーで onSubmit、「キャンセル」・Esc キーで onCancel', async () => {
    const { props, user } = renderView({ loginId: 'yamada' });

    await user.click(screen.getByRole('button', { name: '追加する' }));
    await user.type(screen.getByLabelText('ログイン ID'), '{Enter}');
    expect(props.onSubmit).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole('button', { name: 'キャンセル' }));
    await user.keyboard('{Escape}');
    expect(props.onCancel).toHaveBeenCalledTimes(2);
  });

  it('入力欄のエラーと、サーバーのエラーを表示する', () => {
    renderView({
      fieldErrors: { loginId: 'ログイン ID を入力してください' },
      errorMessage: 'このログイン ID はすでに使われています',
    });

    expect(screen.getByLabelText('ログイン ID')).toHaveAccessibleDescription(
      'ログイン ID を入力してください',
    );
    expect(screen.getByRole('alert')).toHaveTextContent('このログイン ID はすでに使われています');
  });

  it('送信中はボタンを押せず、「追加中…」と表示する', () => {
    renderView({ submitting: true });

    expect(screen.getByRole('button', { name: '追加中…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'キャンセル' })).toBeDisabled();
  });
});
