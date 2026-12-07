import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import LoginView, { type LoginViewProps } from '../../../src/pages/login/LoginView';

function renderView(overrides: Partial<LoginViewProps> = {}) {
  const props: LoginViewProps = {
    loginId: '',
    password: '',
    submitting: false,
    canSubmit: false,
    errorMessage: null,
    infoMessage: null,
    onLoginIdChange: vi.fn(),
    onPasswordChange: vi.fn(),
    onSubmit: vi.fn(),
    ...overrides,
  };
  render(<LoginView {...props} />);
  return { props, user: userEvent.setup() };
}

describe('LoginView', () => {
  it('サービス名・見出し・入力欄を表示する。パスワードは伏せ字にする', () => {
    renderView({ loginId: 'admin', password: 'secret' });

    expect(screen.getByText('ローカルAIスタジオ')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'ログイン' })).toBeInTheDocument();
    expect(screen.getByLabelText('ログイン ID')).toHaveValue('admin');
    expect(screen.getByLabelText('パスワード')).toHaveValue('secret');
    expect(screen.getByLabelText('パスワード')).toHaveAttribute('type', 'password');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    // フッター（コピーライト）
    expect(screen.getByRole('contentinfo')).toHaveTextContent('© Local AI Studio');
  });

  it('canSubmit が false のときはボタンを押せない', () => {
    renderView({ canSubmit: false });
    expect(screen.getByRole('button', { name: 'ログイン' })).toBeDisabled();
  });

  it('入力すると、onLoginIdChange・onPasswordChange が呼ばれる', async () => {
    const { props, user } = renderView();

    await user.type(screen.getByLabelText('ログイン ID'), 'a');
    await user.type(screen.getByLabelText('パスワード'), 'b');

    expect(props.onLoginIdChange).toHaveBeenCalledWith('a');
    expect(props.onPasswordChange).toHaveBeenCalledWith('b');
  });

  it('ボタンを押すと onSubmit が呼ばれる', async () => {
    const { props, user } = renderView({ loginId: 'admin', password: 'x', canSubmit: true });

    await user.click(screen.getByRole('button', { name: 'ログイン' }));

    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('入力欄で Enter キーを押すと onSubmit が呼ばれる', async () => {
    const { props, user } = renderView({ loginId: 'admin', password: 'x', canSubmit: true });

    await user.type(screen.getByLabelText('パスワード'), '{Enter}');

    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('送信中は「ログイン中…」と表示する', () => {
    renderView({ submitting: true, canSubmit: false });
    expect(screen.getByRole('button', { name: 'ログイン中…' })).toBeDisabled();
  });

  it('エラーとお知らせを表示する', () => {
    renderView({ errorMessage: 'エラーです', infoMessage: 'お知らせです' });

    expect(screen.getByRole('alert')).toHaveTextContent('エラーです');
    expect(screen.getByRole('status')).toHaveTextContent('お知らせです');
  });
});
