import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { projectLibraryImage } from './helpers/imageSearchFixtures';
import {
  MEMBER_ME,
  PROJECT_A,
  PROJECT_B,
  callsTo,
  projectResponse,
  renderApp,
  stubApi,
} from './helpers/mockApi';

// 画面全体のテスト：一般ユーザーの画像ライブラリの画面（16_screen_image_search.md の「8.」、17_screen_layout.md の「3.」）

/** 画像検索が有効なプロジェクト A・B */
const SEARCH_A = { ...PROJECT_A, features: { ...PROJECT_A.features, image_search: true } };
const SEARCH_B = { ...PROJECT_B, features: { ...PROJECT_B.features, image_search: true } };

const LIBRARY = { id: 5, name: '試しの画像', description: '試しに登録した画像' };

describe('画像ライブラリ', () => {
  it('左のメニューの「画像ライブラリ」から開き、画像の一覧と元の画像のダイアログを出す', async () => {
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json({ ...MEMBER_ME, projects: [SEARCH_A, PROJECT_B] }),
      'GET /api/projects/1': () =>
        Response.json({ ...projectResponse(SEARCH_A), image_libraries: [LIBRARY] }),
      'GET /api/projects/1/image-libraries/5/images': () =>
        Response.json([
          projectLibraryImage(),
          projectLibraryImage({ id: 8, name: 'b.png', width: 800, height: 600 }),
        ]),
    });
    const user = userEvent.setup();

    renderApp('/projects/1/image-search');
    const nav = await screen.findByRole('navigation', { name: '機能メニュー' });
    await user.click(await within(nav).findByRole('link', { name: '画像ライブラリ' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: '画像ライブラリ' }),
    ).toBeInTheDocument();
    // ライブラリが 1 つだけなので、選んだ状態で一覧を出す
    expect(screen.getByRole('combobox', { name: '画像ライブラリ' })).toHaveValue('5');
    expect(screen.getByText('試しに登録した画像')).toBeInTheDocument();
    expect(await screen.findByText('2 枚')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: '画像の一覧' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    // 画像ライブラリの画面は、右のカラム（会話の一覧）を出さない
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'b.pngを大きく表示' }));
    const dialog = screen.getByRole('dialog', { name: 'b.png' });
    expect(within(dialog).getByRole('img', { name: 'b.png' })).toHaveAttribute(
      'src',
      '/api/projects/1/library-images/8/original',
    );
    expect(within(dialog).getByText('800×600')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(callsTo(fetchMock, 'GET /api/projects/1/image-libraries/5/images')).toHaveLength(1);
  });

  it('一覧の読み込みが 404 なら「この画像ライブラリは使えません」と出し、選択肢を最新にする', async () => {
    let assigned = [LIBRARY];
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json({ ...MEMBER_ME, projects: [SEARCH_A, PROJECT_B] }),
      'GET /api/projects/1': () =>
        Response.json({ ...projectResponse(SEARCH_A), image_libraries: assigned }),
      'GET /api/projects/1/image-libraries/5/images': () => {
        // 割り当てを外されたあとに開いた
        assigned = [];
        return Response.json({ detail: '画像ライブラリが見つかりません' }, { status: 404 });
      },
    });

    renderApp('/projects/1/image-libraries');

    expect(await screen.findByText('この画像ライブラリは使えません')).toBeInTheDocument();
    // プロジェクトの情報を取り直し、使えるライブラリがない表示に変わる
    expect(
      await screen.findByText('使える画像ライブラリがありません。管理者に連絡してください'),
    ).toBeInTheDocument();
    expect(callsTo(fetchMock, 'GET /api/projects/1')).toHaveLength(2);
  });

  it('画像検索が無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(MEMBER_ME),
      'GET /api/projects/1': () => Response.json(projectResponse(PROJECT_A)),
    });

    renderApp('/projects/1/image-libraries');

    expect(
      await screen.findByRole('heading', { level: 1, name: '画像ライブラリ' }),
    ).toBeInTheDocument();
    expect(screen.getByText('この機能はこのプロジェクトでは使えません')).toBeInTheDocument();
  });

  it('ヘッダーでプロジェクトを切り替えると、移った先で画像検索が有効なら画像ライブラリの画面へ移る', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json({ ...MEMBER_ME, projects: [SEARCH_A, SEARCH_B] }),
      'GET /api/projects/1': () =>
        Response.json({ ...projectResponse(SEARCH_A), image_libraries: [LIBRARY] }),
      'GET /api/projects/2': () =>
        Response.json({
          ...projectResponse(SEARCH_B),
          image_libraries: [{ id: 6, name: '社内の資料', description: '' }],
        }),
      'GET /api/projects/1/image-libraries/5/images': () => Response.json([projectLibraryImage()]),
      'GET /api/projects/2/image-libraries/6/images': () =>
        Response.json([
          projectLibraryImage({ id: 20, name: 'x.png' }),
          projectLibraryImage({ id: 21, name: 'y.png' }),
          projectLibraryImage({ id: 22, name: 'z.png' }),
        ]),
    });
    const user = userEvent.setup();

    renderApp('/projects/1/image-libraries');
    expect(await screen.findByText('1 枚')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Aプロジェクト' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Bプロジェクト' }));

    expect(await screen.findByRole('button', { name: 'Bプロジェクト' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: '画像ライブラリ' })).toBeInTheDocument();
    // B のライブラリ（1 つだけなので選んだ状態）の一覧に変わる
    expect(await screen.findByText('3 枚')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '画像ライブラリ' })).toHaveValue('6');
  });

  it('ヘッダーでプロジェクトを切り替えると、移った先で画像検索が無効なら最初の機能の画面へ移る', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json({ ...MEMBER_ME, projects: [SEARCH_A, PROJECT_B] }),
      'GET /api/projects/1': () =>
        Response.json({ ...projectResponse(SEARCH_A), image_libraries: [LIBRARY] }),
      'GET /api/projects/2': () => Response.json(projectResponse(PROJECT_B)),
      'GET /api/projects/1/image-libraries/5/images': () => Response.json([projectLibraryImage()]),
    });
    const user = userEvent.setup();

    renderApp('/projects/1/image-libraries');
    expect(await screen.findByText('1 枚')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Aプロジェクト' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Bプロジェクト' }));

    // B は画像生成・RAG が有効で画像検索が無効なので、最初の機能（画像生成）の画面になる
    expect(await screen.findByRole('heading', { level: 1, name: '画像生成' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bプロジェクト' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: '機能メニュー' });
    expect(within(nav).queryByRole('link', { name: '画像ライブラリ' })).not.toBeInTheDocument();
  });
});
