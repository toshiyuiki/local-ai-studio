import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_ME,
  MEMBER_ME,
  PROJECT_A,
  projectResponse,
  callsTo,
  noContent,
  renderApp,
  stubApi,
  unauthorized,
} from './helpers/mockApi';

// 画面全体のテスト：主要な流れだけを確かめる（06_frontend_architecture.md の「5.」）。
// 細かい表示（エラーの文言など）は、View・Presenter・Model のテストで確かめる

const EXPIRED_MESSAGE = 'ログインの有効期限が切れました。もう一度ログインしてください';

/** ログイン画面でログイン ID とパスワードを入力し、Enter キーで送信する */
async function loginAs(user: ReturnType<typeof userEvent.setup>, loginId: string) {
  await user.type(screen.getByLabelText('ログイン ID'), loginId);
  await user.type(screen.getByLabelText('パスワード'), 'password123{Enter}');
}

/** ユーザーメニューを開いて、項目を選ぶ */
async function selectUserMenu(user: ReturnType<typeof userEvent.setup>, item: string) {
  await user.click(await screen.findByRole('button', { name: /管理者さん/ }));
  await user.click(screen.getByRole('menuitem', { name: item }));
}

describe('ログイン状態の確認', () => {
  it('確認が終わるまでは「読み込み中」を表示し、ログイン画面も通常の画面も出さない', async () => {
    let resolveMe: (response: Response) => void = () => {};
    stubApi({
      'GET /api/auth/me': () =>
        new Promise<Response>((resolve) => {
          resolveMe = resolve;
        }),
    });

    renderApp('/');

    expect(screen.getByText('読み込み中…')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'ログイン' })).not.toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();

    resolveMe(unauthorized());
    expect(await screen.findByRole('heading', { name: 'ログイン' })).toBeInTheDocument();
  });

  it('ログインしていないときに / を開くと、ヘッダー・サイドバーなしでログイン画面が表示される', async () => {
    stubApi({ 'GET /api/auth/me': () => unauthorized() });

    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'ログイン' })).toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByText(EXPIRED_MESSAGE)).not.toBeInTheDocument();
  });

  it('サーバーに接続できないときは、メッセージと「再読み込み」を表示し、押すと確認をやり直す', async () => {
    let meResponse: () => Response = () => new Response('', { status: 502 });
    const fetchMock = stubApi({ 'GET /api/auth/me': () => meResponse() });
    const user = userEvent.setup();

    renderApp('/');

    expect(await screen.findByRole('alert')).toHaveTextContent('サーバーに接続できませんでした');

    meResponse = () => Response.json(ADMIN_ME);
    await user.click(screen.getByRole('button', { name: '再読み込み' }));

    expect(await screen.findByRole('banner')).toHaveTextContent('管理者さん');
    expect(callsTo(fetchMock, 'GET /api/auth/me')).toHaveLength(2);
  });

  it('ログイン中に /login を開くと、/ へ移る', async () => {
    stubApi({ 'GET /api/auth/me': () => Response.json(ADMIN_ME) });

    renderApp('/login');

    // 参加しているプロジェクトがないため、/ ではその旨を表示する
    expect(await screen.findByText(/参加しているプロジェクトがありません/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'ログイン' })).not.toBeInTheDocument();
  });
});

describe('ログイン', () => {
  it('ログインに成功すると、もとの画面へ戻り、ヘッダーに表示名が出る', async () => {
    let loggedIn = false;
    stubApi({
      'GET /api/auth/me': () => (loggedIn ? Response.json(MEMBER_ME) : unauthorized()),
      'POST /api/auth/login': () => {
        loggedIn = true;
        return Response.json(MEMBER_ME);
      },
      'GET /api/projects/1': () => Response.json(projectResponse(PROJECT_A)),
    });
    const user = userEvent.setup();

    renderApp('/projects/1/chat');
    await screen.findByRole('heading', { name: 'ログイン' });
    await loginAs(user, 'taro');

    expect(await screen.findByRole('heading', { level: 1, name: 'チャット' })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toHaveTextContent('山田太郎');
  });

  it('ログインに失敗すると、ログイン画面のままエラーを表示する', async () => {
    stubApi({
      'GET /api/auth/me': () => unauthorized(),
      'POST /api/auth/login': () =>
        Response.json({ detail: 'ログイン ID またはパスワードが違います' }, { status: 401 }),
    });
    const user = userEvent.setup();

    renderApp('/login');
    await screen.findByRole('heading', { name: 'ログイン' });
    await loginAs(user, 'admin');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'ログイン ID またはパスワードが違います',
    );
    expect(screen.getByRole('heading', { name: 'ログイン' })).toBeInTheDocument();
  });
});

describe('ユーザーメニューとログアウト', () => {
  it('ログアウトすると、ログイン画面へ移る', async () => {
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'POST /api/auth/logout': () => noContent(),
    });
    const user = userEvent.setup();

    renderApp('/account/password');
    await selectUserMenu(user, 'ログアウト');

    expect(await screen.findByRole('heading', { name: 'ログイン' })).toBeInTheDocument();
    expect(screen.queryByText(EXPIRED_MESSAGE)).not.toBeInTheDocument();
    expect(callsTo(fetchMock, 'POST /api/auth/logout')).toHaveLength(1);
  });

  it('ログアウトの API が失敗しても、ログイン画面へ移る', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'POST /api/auth/logout': () => Promise.reject(new TypeError('Failed to fetch')),
    });
    const user = userEvent.setup();

    renderApp('/');
    await selectUserMenu(user, 'ログアウト');

    expect(await screen.findByRole('heading', { name: 'ログイン' })).toBeInTheDocument();
  });

  it('ログアウトした後にログインすると、もとの画面ではなく / へ移る', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'POST /api/auth/logout': () => noContent(),
      'POST /api/auth/login': () => Response.json(ADMIN_ME),
    });
    const user = userEvent.setup();

    renderApp('/admin/users');
    await selectUserMenu(user, 'ログアウト');
    await screen.findByRole('heading', { name: 'ログイン' });
    await loginAs(user, 'admin');

    expect(await screen.findByText(/参加しているプロジェクトがありません/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'ユーザー' })).not.toBeInTheDocument();
  });

  it('「パスワードの変更」を選ぶと、パスワードの変更画面へ移る', async () => {
    stubApi({ 'GET /api/auth/me': () => Response.json(ADMIN_ME) });
    const user = userEvent.setup();

    renderApp('/');
    await selectUserMenu(user, 'パスワードの変更');

    expect(screen.getByRole('heading', { level: 1, name: 'パスワードの変更' })).toBeInTheDocument();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

describe('パスワードの変更', () => {
  it('変更に成功すると、画面にとどまり、成功のメッセージを表示する', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'PUT /api/auth/password': () => noContent(),
    });
    const user = userEvent.setup();

    renderApp('/account/password');
    await screen.findByRole('heading', { level: 1, name: 'パスワードの変更' });
    await user.type(screen.getByLabelText('今のパスワード'), 'old-password');
    await user.type(screen.getByLabelText('新しいパスワード'), 'new-password');
    await user.type(screen.getByLabelText('新しいパスワード（確認）'), 'new-password');
    await user.click(screen.getByRole('button', { name: '変更する' }));

    expect(await screen.findByRole('status')).toHaveTextContent('パスワードを変更しました');
    expect(screen.getByRole('banner')).toBeInTheDocument();
  });
});

describe('ログイン中の 401（期限切れ）', () => {
  it('API が 401 を返すと、ログイン画面へ移り、期限切れのメッセージを表示する。ログインすると元の画面へ戻る', async () => {
    let expired = true;
    stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      // システムの状態の画面が呼ぶ API が、ログインし直すまでは 401 を返す（セッションの期限切れ）
      'GET /api/health': () =>
        expired ? unauthorized() : Response.json({ status: 'ok', db: 'ok' }),
      'POST /api/auth/login': () => {
        expired = false;
        return Response.json(ADMIN_ME);
      },
    });
    const user = userEvent.setup();

    renderApp('/admin');

    expect(await screen.findByText(EXPIRED_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'ログイン' })).toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();

    await loginAs(user, 'admin');

    // もとの画面（システムの状態）へ戻る
    expect(await screen.findByTestId('health-backend')).toHaveTextContent('正常');
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.queryByText(EXPIRED_MESSAGE)).not.toBeInTheDocument();
  });

  it('パスワードの変更で 401 が返ると、ログイン画面へ移り、期限切れのメッセージを表示する', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'PUT /api/auth/password': () => unauthorized(),
    });
    const user = userEvent.setup();

    renderApp('/account/password');
    await screen.findByRole('heading', { level: 1, name: 'パスワードの変更' });
    await user.type(screen.getByLabelText('今のパスワード'), 'old-password');
    await user.type(screen.getByLabelText('新しいパスワード'), 'new-password');
    await user.type(screen.getByLabelText('新しいパスワード（確認）'), 'new-password');
    await user.click(screen.getByRole('button', { name: '変更する' }));

    expect(await screen.findByText(EXPIRED_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'ログイン' })).toBeInTheDocument();
  });
});
