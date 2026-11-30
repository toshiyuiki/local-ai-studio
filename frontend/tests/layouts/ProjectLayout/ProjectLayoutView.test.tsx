import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ProjectLayoutView, {
  type ProjectLayoutViewProps,
} from '../../../src/layouts/ProjectLayout/ProjectLayoutView';

function renderView(overrides: Partial<ProjectLayoutViewProps> = {}) {
  const props: ProjectLayoutViewProps = {
    sidebarItems: [
      { to: '/projects/1/chat', label: 'チャット' },
      { to: '/projects/1/images', label: '画像生成' },
    ],
    status: null,
    onReload: vi.fn(),
    children: <p>機能の画面</p>,
    ...overrides,
  };
  render(
    <MemoryRouter>
      <ProjectLayoutView {...props} />
    </MemoryRouter>,
  );
  return props;
}

describe('ProjectLayoutView', () => {
  it('サイドバーに渡した機能だけを出し、中身を表示する', () => {
    renderView();

    const nav = screen.getByRole('navigation', { name: '機能メニュー' });
    expect(nav).toHaveTextContent('チャット画像生成');
    expect(screen.queryByRole('link', { name: 'RAG' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'チャット' })).toHaveAttribute(
      'href',
      '/projects/1/chat',
    );
    expect(screen.getByRole('main')).toHaveTextContent('機能の画面');
  });

  it('取得中は「読み込み中…」を表示する', () => {
    renderView({ status: { kind: 'loading' } });

    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');
    expect(screen.queryByText('機能の画面')).not.toBeInTheDocument();
  });

  it('見つからないときは「プロジェクトが見つかりません」と / へのリンクを表示する', () => {
    renderView({ status: { kind: 'notFound' } });

    expect(
      screen.getByRole('heading', { level: 1, name: 'プロジェクトが見つかりません' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'トップへ戻る' })).toHaveAttribute('href', '/');
  });

  it('そのほかのエラーは、メッセージと「再読み込み」を表示し、押すと onReload が呼ばれる', async () => {
    const props = renderView({
      status: { kind: 'error', message: 'プロジェクトを読み込めませんでした（500）' },
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'プロジェクトを読み込めませんでした（500）',
    );
    await userEvent.setup().click(screen.getByRole('button', { name: '再読み込み' }));
    expect(props.onReload).toHaveBeenCalledTimes(1);
  });

  it('conversationList を渡すと、右のカラム「会話の履歴」に出す（メニュー・メインには入れない）', () => {
    renderView({ conversationList: <p>会話の一覧</p> });

    const aside = screen.getByRole('complementary', { name: '会話の履歴' });
    expect(aside).toHaveTextContent('会話の一覧');
    expect(screen.getByRole('main')).not.toHaveTextContent('会話の一覧');
    expect(screen.getByRole('navigation', { name: '機能メニュー' })).not.toHaveTextContent(
      '会話の一覧',
    );
    // メインのあと（右）に置く
    expect(
      screen.getByRole('main').compareDocumentPosition(aside) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('conversationList がなければ、右のカラムを出さない', () => {
    renderView({ conversationList: null });

    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  it('区切りと「管理画面」を含む項目を、そのままメニューに出す', () => {
    renderView({
      sidebarItems: [
        { to: '/projects/1/chat', label: 'チャット' },
        { to: '/admin', label: '管理画面', separatorBefore: true },
      ],
    });

    const nav = screen.getByRole('navigation', { name: '機能メニュー' });
    expect(within(nav).getByRole('separator')).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: '管理画面' })).toHaveAttribute('href', '/admin');
  });
});
