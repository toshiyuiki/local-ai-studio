import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import UserDetailView, {
  type UserBasicSectionProps,
  type UserDetailViewProps,
  type UserPasswordSectionProps,
} from '../../../../src/pages/admin/users/UserDetailView';

function basicProps(overrides: Partial<UserBasicSectionProps> = {}): UserBasicSectionProps {
  return {
    loginId: 'yamada',
    displayName: '山田',
    role: 'user',
    isActive: true,
    displayNameError: null,
    canChangeRoleAndStatus: true,
    canSave: true,
    saving: false,
    message: null,
    onDisplayNameChange: vi.fn(),
    onRoleChange: vi.fn(),
    onActiveChange: vi.fn(),
    onSave: vi.fn(),
    ...overrides,
  };
}

function passwordProps(): UserPasswordSectionProps {
  return {
    password: '',
    error: null,
    submitting: false,
    message: null,
    onPasswordChange: vi.fn(),
    onSubmit: vi.fn(),
  };
}

function renderView(overrides: Partial<UserDetailViewProps> = {}) {
  const props: UserDetailViewProps = {
    status: null,
    onReload: vi.fn(),
    basic: basicProps(),
    password: passwordProps(),
    isSelf: false,
    projects: [
      {
        id: 1,
        name: 'サンプルプロジェクト',
        detailPath: '/admin/projects/1',
        status: '利用中',
        joinedAt: '2026-11-13 10:00',
      },
    ],
    confirm: null,
    ...overrides,
  };
  render(
    <MemoryRouter>
      <UserDetailView {...props} />
    </MemoryRouter>,
  );
  return { props, user: userEvent.setup() };
}

describe('UserDetailView', () => {
  it('3つの区画（基本の情報・パスワードの再設定・参加しているプロジェクト）を表示する', () => {
    renderView();

    expect(screen.getByRole('heading', { name: '基本の情報' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'パスワードの再設定' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '参加しているプロジェクト' })).toBeInTheDocument();
    // ログイン ID は変えられない
    expect(screen.getByLabelText('ログイン ID')).toHaveAttribute('readonly');
    expect(screen.getByRole('link', { name: 'サンプルプロジェクト' })).toHaveAttribute(
      'href',
      '/admin/projects/1',
    );
  });

  it('入力・保存で props の関数が呼ばれる', async () => {
    const { props, user } = renderView();

    await user.type(screen.getByLabelText('表示名'), '!');
    await user.selectOptions(screen.getByLabelText('ロール'), '管理者');
    await user.selectOptions(screen.getByLabelText('状態'), '無効');
    await user.click(screen.getByRole('button', { name: '保存する' }));

    expect(props.basic?.onDisplayNameChange).toHaveBeenCalledWith('山田!');
    expect(props.basic?.onRoleChange).toHaveBeenCalledWith('admin');
    expect(props.basic?.onActiveChange).toHaveBeenCalledWith(false);
    expect(props.basic?.onSave).toHaveBeenCalledTimes(1);
  });

  it('保存できないときは「保存する」を押せない', () => {
    renderView({ basic: basicProps({ canSave: false }) });
    expect(screen.getByRole('button', { name: '保存する' })).toBeDisabled();
  });

  it('自分自身のときは、ロールと状態を変えられず、パスワードの変更画面へのリンクを出す', () => {
    renderView({
      basic: basicProps({ canChangeRoleAndStatus: false }),
      password: null,
      isSelf: true,
    });

    expect(screen.getByLabelText('ロール')).toBeDisabled();
    expect(screen.getByLabelText('状態')).toBeDisabled();
    expect(screen.queryByRole('heading', { name: 'パスワードの再設定' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'パスワードの変更' })).toHaveAttribute(
      'href',
      '/account/password',
    );
  });

  it('パスワードの再設定で onSubmit が呼ばれ、メッセージを表示する', async () => {
    const password = {
      ...passwordProps(),
      message: { kind: 'success' as const, text: '再設定しました' },
    };
    const { user } = renderView({ password });

    expect(screen.getByRole('status')).toHaveTextContent('再設定しました');
    await user.click(screen.getByRole('button', { name: '再設定する' }));
    expect(password.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('確認のダイアログを表示する', () => {
    renderView({
      confirm: {
        title: 'ユーザーを無効にする',
        message: '山田さんを無効にします。ログイン中であればすぐにログアウトされます',
        confirmLabel: '無効にする',
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
      },
    });

    expect(screen.getByRole('dialog', { name: 'ユーザーを無効にする' })).toHaveTextContent(
      '山田さんを無効にします。ログイン中であればすぐにログアウトされます',
    );
  });

  it('見つからないときは「ユーザーが見つかりません」と一覧へのリンク', () => {
    renderView({ status: { kind: 'notFound' }, basic: null, password: null, projects: [] });

    expect(screen.getByRole('alert')).toHaveTextContent('ユーザーが見つかりません');
    expect(screen.getByRole('link', { name: 'ユーザーの一覧へ' })).toHaveAttribute(
      'href',
      '/admin/users',
    );
    expect(screen.queryByRole('heading', { name: '基本の情報' })).not.toBeInTheDocument();
  });
});
