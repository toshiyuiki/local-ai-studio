import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import AdminLayoutView from '../../../src/layouts/AdminLayout/AdminLayoutView';

describe('AdminLayoutView', () => {
  it('管理者のときは、管理のメニューと中身を表示する', () => {
    render(
      <MemoryRouter>
        <AdminLayoutView isAdmin>
          <p>管理画面の中身</p>
        </AdminLayoutView>
      </MemoryRouter>,
    );

    expect(screen.getByRole('navigation', { name: '管理メニュー' })).toBeInTheDocument();
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'システムの状態',
      'ユーザー',
      'プロジェクト',
      'LLM',
      '画像生成モデル',
      'ナレッジ',
      '画像ライブラリ',
      '利用状況',
      '操作ログ',
    ]);
    expect(screen.getByRole('link', { name: 'ユーザー' })).toHaveAttribute('href', '/admin/users');
    expect(screen.getByRole('main')).toHaveTextContent('管理画面の中身');
  });

  it('管理者でないときは、権限がない旨だけを表示し、サイドバーも中身も出さない', () => {
    render(
      <MemoryRouter>
        <AdminLayoutView isAdmin={false}>
          <p>管理画面の中身</p>
        </AdminLayoutView>
      </MemoryRouter>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('この画面を表示する権限がありません');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByText('管理画面の中身')).not.toBeInTheDocument();
  });
});
