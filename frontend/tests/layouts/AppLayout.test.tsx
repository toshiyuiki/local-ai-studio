import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MEMBER_ME, renderApp, stubApi } from '../helpers/mockApi';

// 画面の土台（ヘッダー・サイドバー・メイン）。画面全体で確かめる
describe('AppLayout', () => {
  beforeEach(() => {
    stubApi({ 'GET /api/auth/me': () => Response.json(MEMBER_ME) });
  });

  it('ヘッダー（サービス名・プロジェクトの切り替え・ユーザーメニュー）・メイン・フッターが表示される', async () => {
    renderApp('/account/password');

    // ヘッダー（ログインの確認が終わってから表示される）
    expect(await screen.findByRole('banner')).toHaveTextContent('ローカルAIスタジオ');
    expect(screen.getByTestId('project-switcher')).toBeInTheDocument();
    expect(screen.getByTestId('user-menu')).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    // フッター（コピーライト）
    expect(screen.getByRole('contentinfo')).toHaveTextContent('© Local AI Studio');
    // ロゴのアイコンは読み上げず、リンクの読み上げ名はサービス名のまま
    const titleLink = screen.getByRole('link', { name: 'ローカルAIスタジオ' });
    expect(titleLink.querySelector('[data-icon="comic_bubble"]')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    // プロジェクトの画面・管理画面でないときは、サイドバーを出さない
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('存在しないパスでは「ページが見つかりません」を、サイドバーなしで表示する', async () => {
    renderApp('/unknown');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'ページが見つかりません' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it.each(['/chat', '/images', '/rag'])(
    '前のアドレス（%s）は「ページが見つかりません」になる',
    async (path) => {
      renderApp(path);

      expect(
        await screen.findByRole('heading', { level: 1, name: 'ページが見つかりません' }),
      ).toBeInTheDocument();
    },
  );
});
