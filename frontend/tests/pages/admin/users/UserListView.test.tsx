import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import UserListView, {
  type UserListViewProps,
} from '../../../../src/pages/admin/users/UserListView';

function renderView(overrides: Partial<UserListViewProps> = {}) {
  const props: UserListViewProps = {
    status: null,
    rows: [
      {
        id: 2,
        loginId: 'yamada',
        displayName: '山田',
        role: '一般',
        status: '無効',
        createdAt: '2026-11-13 10:00',
        detailPath: '/admin/users/2',
      },
    ],
    message: null,
    onReload: vi.fn(),
    onAdd: vi.fn(),
    ...overrides,
  };
  render(
    <MemoryRouter>
      <UserListView {...props} />
    </MemoryRouter>,
  );
  return props;
}

describe('UserListView', () => {
  it('一覧の列と行を表示し、ログイン ID は詳細へのリンク', () => {
    renderView();

    const table = screen.getByRole('table', { name: 'ユーザーの一覧' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['ログイン ID', '表示名', 'ロール', '状態', '作成日時']);
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent(
      'yamada山田一般無効2026-11-13 10:00',
    );
    expect(screen.getByRole('link', { name: 'yamada' })).toHaveAttribute('href', '/admin/users/2');
  });

  it('行がないときは「ユーザーがいません」', () => {
    renderView({ rows: [] });
    expect(screen.getByText('ユーザーがいません')).toBeInTheDocument();
  });

  it('「ユーザーを追加」で onAdd が呼ばれ、成功のメッセージを表示できる', async () => {
    const props = renderView({ message: 'ユーザー「yamada」を追加しました' });

    expect(screen.getByRole('status')).toHaveTextContent('ユーザー「yamada」を追加しました');
    await userEvent.setup().click(screen.getByRole('button', { name: 'ユーザーを追加' }));
    expect(props.onAdd).toHaveBeenCalledTimes(1);
  });

  it('取得中・エラーのときは、表の代わりにその表示を出す', () => {
    renderView({ status: { kind: 'error', message: '読み込めませんでした' } });

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('読み込めませんでした');
  });
});
