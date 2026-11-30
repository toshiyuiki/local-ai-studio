import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import LoadStatusView from '../../../src/pages/admin/LoadStatusView';

const NOT_FOUND = {
  message: 'ユーザーが見つかりません',
  linkTo: '/admin/users',
  linkLabel: '一覧へ',
};

describe('LoadStatusView', () => {
  it('取得中は「読み込み中…」', () => {
    render(<LoadStatusView status={{ kind: 'loading' }} onReload={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');
  });

  it('エラーはメッセージと「再読み込み」', async () => {
    const onReload = vi.fn();
    render(
      <LoadStatusView status={{ kind: 'error', message: '読めません' }} onReload={onReload} />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('読めません');
    await userEvent.setup().click(screen.getByRole('button', { name: '再読み込み' }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('見つからないときは、文言と戻る先のリンク', () => {
    render(
      <MemoryRouter>
        <LoadStatusView status={{ kind: 'notFound' }} onReload={vi.fn()} notFound={NOT_FOUND} />
      </MemoryRouter>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('ユーザーが見つかりません');
    expect(screen.getByRole('link', { name: '一覧へ' })).toHaveAttribute('href', '/admin/users');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
