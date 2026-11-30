import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import MemberAddDialogView, {
  type MemberAddDialogViewProps,
} from '../../../../src/pages/admin/projects/MemberAddDialogView';

function renderView(overrides: Partial<MemberAddDialogViewProps> = {}) {
  const props: MemberAddDialogViewProps = {
    status: null,
    options: [
      { value: '1', label: '管理者さん（admin）' },
      { value: '4', label: '佐藤（sato）・無効' },
    ],
    selectedUserId: '',
    errorMessage: null,
    canSubmit: false,
    submitting: false,
    onSelect: vi.fn(),
    onReload: vi.fn(),
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
  render(<MemberAddDialogView {...props} />);
  return { props, user: userEvent.setup() };
}

describe('MemberAddDialogView', () => {
  it('ユーザーの選択欄を表示し、選ぶと onSelect が呼ばれる', async () => {
    const { props, user } = renderView();

    expect(screen.getByRole('dialog', { name: 'メンバーを追加' })).toBeInTheDocument();
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      '選択してください',
      '管理者さん（admin）',
      '佐藤（sato）・無効',
    ]);
    expect(screen.getByRole('button', { name: '追加する' })).toBeDisabled();

    await user.selectOptions(screen.getByLabelText('ユーザー'), '4');
    expect(props.onSelect).toHaveBeenCalledWith('4');
  });

  it('押せるときに「追加する」で onSubmit が呼ばれる。エラーを表示できる', async () => {
    const { props, user } = renderView({
      selectedUserId: '4',
      canSubmit: true,
      errorMessage: 'すでにメンバーです',
    });

    expect(screen.getByRole('alert')).toHaveTextContent('すでにメンバーです');
    await user.click(screen.getByRole('button', { name: '追加する' }));
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('追加できるユーザーがいないときは、その旨を表示する', () => {
    renderView({ options: [] });

    expect(screen.getByText('追加できるユーザーがいません')).toBeInTheDocument();
    expect(screen.queryByLabelText('ユーザー')).not.toBeInTheDocument();
  });
});
