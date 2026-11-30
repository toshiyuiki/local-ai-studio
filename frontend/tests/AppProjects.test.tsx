import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { saveLastProjectId } from '../src/services/projects/lastProject';
import {
  ADMIN_ME,
  MEMBER_ME,
  PROJECT_A,
  PROJECT_B,
  projectResponse,
  renderApp,
  stubApi,
} from './helpers/mockApi';

// 画面全体のテスト：プロジェクトの選択・切り替えの主要な流れ（11_screen_user_project.md の「9.」）

/** 一般ユーザー（A・B に参加）としてログインしている API */
function stubMember() {
  return stubApi({
    'GET /api/auth/me': () => Response.json(MEMBER_ME),
    'GET /api/projects/1': () => Response.json(projectResponse(PROJECT_A)),
    'GET /api/projects/2': () => Response.json(projectResponse(PROJECT_B)),
  });
}

describe('プロジェクトを選ぶ', () => {
  it('/ を開くと、最後に使ったプロジェクトの最初の機能の画面へ移る', async () => {
    stubMember();
    saveLastProjectId(2);

    renderApp('/');

    // B は画像生成・RAG が有効なので、画像生成の画面になる
    expect(await screen.findByRole('heading', { level: 1, name: '画像生成' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bプロジェクト' })).toBeInTheDocument();
  });

  it('最後に使ったプロジェクトがないときは、先頭のプロジェクトへ移り、それを最後に使ったものとして保存する', async () => {
    stubMember();

    renderApp('/');

    expect(await screen.findByRole('heading', { level: 1, name: 'チャット' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aプロジェクト' })).toBeInTheDocument();
    expect(window.localStorage.getItem('las.lastProjectId')).toBe('1');
  });

  it('参加しているプロジェクトがないときは、その旨を表示する（管理者には管理画面へのリンクも出す）', async () => {
    stubApi({ 'GET /api/auth/me': () => Response.json(ADMIN_ME) });

    renderApp('/');

    expect(await screen.findByText(/参加しているプロジェクトがありません/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'プロジェクトの管理へ' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'プロジェクトがありません' })).toBeDisabled();
  });
});

describe('プロジェクトの画面', () => {
  it('サイドバーには、有効な機能だけが出る', async () => {
    stubMember();

    renderApp('/projects/2/images');
    await screen.findByRole('heading', { level: 1, name: '画像生成' });

    const nav = screen.getByRole('navigation', { name: '機能メニュー' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['画像生成', 'RAG']);
    expect(within(nav).getByRole('link', { name: 'RAG' })).toHaveAttribute(
      'href',
      '/projects/2/rag',
    );
  });

  it('管理者には、機能のメニューの最後に区切りと「管理画面」が出る。会話の履歴（右のカラム）は出ない', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json({ ...ADMIN_ME, projects: [PROJECT_B] }),
      'GET /api/projects/2': () => Response.json(projectResponse(PROJECT_B)),
    });

    renderApp('/projects/2/images');
    await screen.findByRole('heading', { level: 1, name: '画像生成' });

    const nav = screen.getByRole('navigation', { name: '機能メニュー' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['画像生成', 'RAG', '管理画面']);
    expect(within(nav).getByRole('separator')).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: '管理画面' })).toHaveAttribute('href', '/admin');
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  it('プロジェクトを切り替えると、同じ機能の画面へ移る。無効なら最初の機能へ移る', async () => {
    stubMember();
    const user = userEvent.setup();

    renderApp('/projects/1/images');
    await screen.findByRole('heading', { level: 1, name: '画像生成' });

    // A の画像生成 → B の画像生成
    await user.click(screen.getByRole('button', { name: 'Aプロジェクト' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Bプロジェクト' }));
    expect(await screen.findByRole('button', { name: 'Bプロジェクト' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: '画像生成' })).toBeInTheDocument();

    // B の RAG → A は RAG が無効なので、最初の機能（チャット）へ
    await user.click(screen.getByRole('link', { name: 'RAG' }));
    await user.click(screen.getByRole('button', { name: 'Bプロジェクト' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Aプロジェクト' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'チャット' })).toBeInTheDocument();
  });

  it('無効な機能の画面を開くと「この機能はこのプロジェクトでは使えません」', async () => {
    stubMember();

    renderApp('/projects/1/rag');

    expect(await screen.findByText('この機能はこのプロジェクトでは使えません')).toBeInTheDocument();
  });

  it('参加していない・存在しないプロジェクトは「プロジェクトが見つかりません」', async () => {
    stubMember();

    renderApp('/projects/9/chat');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'プロジェクトが見つかりません' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'トップへ戻る' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('button', { name: 'プロジェクトを選択' })).toBeInTheDocument();
  });
});
