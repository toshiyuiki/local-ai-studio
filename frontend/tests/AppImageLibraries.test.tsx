import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ImageLibrary, LibraryImage } from '../src/services/admin/types';
import {
  ADMIN_PROJECT,
  ARCHIVED_IMAGE_LIBRARY,
  IMAGE_LIBRARY,
  projectImageLibrary,
} from './helpers/adminFixtures';
import { ADMIN_ME, callsTo, renderApp, stubApi } from './helpers/mockApi';

// 画面全体のテスト：画像ライブラリの管理の主要な流れ（16_screen_image_search.md の「2.」「3.」）

const NOW = '2026-11-25T10:00:00+09:00';

/** 画像のファイル（中身は [1, 2, 3]） */
function imageFile(name: string): File {
  return new File([new Uint8Array([1, 2, 3])], name);
}

describe('画像ライブラリの管理', () => {
  it('管理のメニューから一覧を開き、画像ライブラリを作って詳細へ移り、画像を登録する', async () => {
    const libraries: ImageLibrary[] = [];
    const images: LibraryImage[] = [];
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/image-libraries': () => Response.json(libraries),
      'POST /api/admin/image-libraries': (init) => {
        const body = JSON.parse(String(init?.body)) as { name: string; description: string };
        const created: ImageLibrary = {
          ...body,
          id: 7,
          is_archived: false,
          image_count: 0,
          project_count: 0,
          created_at: NOW,
          updated_at: NOW,
        };
        libraries.push(created);
        return Response.json(created, { status: 201 });
      },
      'GET /api/admin/image-libraries/7': () =>
        Response.json({ ...libraries[0], image_count: images.length }),
      'GET /api/admin/image-libraries/7/images': () => Response.json(images),
      'POST /api/admin/image-libraries/7/images': (init) => {
        const body = JSON.parse(String(init?.body)) as { name: string; data: string };
        if (body.name === 'dup.png') {
          return Response.json({ detail: '同じ名前の画像がすでにあります' }, { status: 409 });
        }
        const created: LibraryImage = {
          id: images.length + 1,
          name: body.name,
          content_type: 'image/png',
          byte_size: 3,
          width: 10,
          height: 20,
          // 待機中のままだと 3 秒ごとに取り直すので、テストでは完了として返す
          status: 'ready',
          error_message: null,
          created_at: NOW,
          updated_at: NOW,
        };
        images.push(created);
        return Response.json(created, { status: 201 });
      },
    });
    // ブラウザでは「すべてのファイル」に切り替えれば、accept 以外のファイルも選べる
    const user = userEvent.setup({ applyAccept: false });

    renderApp('/admin');
    await user.click(await screen.findByRole('link', { name: '画像ライブラリ' }));
    expect(await screen.findByText('画像ライブラリがありません')).toBeInTheDocument();

    // 作成する
    await user.click(screen.getByRole('button', { name: '画像ライブラリを追加' }));
    const createDialog = screen.getByRole('dialog', { name: '画像ライブラリを追加' });
    await user.type(within(createDialog).getByLabelText('名称'), 'キャラクター資料');
    await user.click(within(createDialog).getByRole('button', { name: '追加する' }));

    // 詳細へ移る
    expect(
      await screen.findByRole('heading', { level: 1, name: '画像ライブラリの詳細' }),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('名称')).toHaveValue('キャラクター資料');
    expect(await screen.findByText('画像がありません')).toBeInTheDocument();

    // 画像を追加する（形式の違うファイルは送らない。409 の画像は失敗として残り、ダイアログは閉じない）
    await user.click(screen.getByRole('button', { name: '画像を追加' }));
    const uploadDialog = screen.getByRole('dialog', { name: '画像を追加' });
    await user.upload(within(uploadDialog).getByLabelText(/登録する画像/), [
      imageFile('a.png'),
      imageFile('b.gif'),
      imageFile('dup.png'),
      imageFile('c.jpg'),
    ]);
    expect(
      within(uploadDialog).getByText('JPEG・PNG・WebP の画像だけ登録できます'),
    ).toBeInTheDocument();
    await user.click(within(uploadDialog).getByRole('button', { name: '登録する' }));

    expect(
      await within(uploadDialog).findByText('dup.png：同じ名前の画像がすでにあります'),
    ).toBeInTheDocument();
    expect(within(uploadDialog).getByRole('status')).toHaveTextContent('3 / 3 枚を送信しました');
    const posts = callsTo(fetchMock, 'POST /api/admin/image-libraries/7/images');
    expect(posts.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { name: 'a.png', data: 'AQID' },
      { name: 'dup.png', data: 'AQID' },
      { name: 'c.jpg', data: 'AQID' },
    ]);

    // 閉じると、登録した画像が一覧に並ぶ
    await user.click(within(uploadDialog).getByRole('button', { name: '閉じる' }));
    const list = await screen.findByRole('list', { name: '画像の一覧' });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(2));
    expect(screen.getByText('2 枚（待機中 0・処理中 0・エラー 0）')).toBeInTheDocument();
    expect(within(list).getByRole('img', { name: 'a.png' })).toHaveAttribute(
      'src',
      '/api/admin/image-libraries/7/images/1/thumbnail',
    );
  });

  it('失敗なく送り終えたら、ダイアログを閉じて登録した枚数を出す', async () => {
    const images: LibraryImage[] = [];
    stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/image-libraries/1': () => Response.json(IMAGE_LIBRARY),
      'GET /api/admin/image-libraries/1/images': () => Response.json(images),
      'POST /api/admin/image-libraries/1/images': (init) => {
        const body = JSON.parse(String(init?.body)) as { name: string };
        const created: LibraryImage = {
          id: images.length + 1,
          name: body.name,
          content_type: 'image/png',
          byte_size: 3,
          width: 10,
          height: 20,
          status: 'ready',
          error_message: null,
          created_at: NOW,
          updated_at: NOW,
        };
        images.push(created);
        return Response.json(created, { status: 201 });
      },
    });
    const user = userEvent.setup();

    renderApp('/admin/image-libraries/1');
    await user.click(await screen.findByRole('button', { name: '画像を追加' }));
    const uploadDialog = screen.getByRole('dialog', { name: '画像を追加' });
    await user.upload(within(uploadDialog).getByLabelText(/登録する画像/), [
      imageFile('a.png'),
      imageFile('b.webp'),
    ]);
    await user.click(within(uploadDialog).getByRole('button', { name: '登録する' }));

    expect(await screen.findByText('2 枚を登録しました')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: '画像を追加' })).toBeNull();
  });

  it('存在しない画像ライブラリは「画像ライブラリが見つかりません」', async () => {
    stubApi({ 'GET /api/auth/me': () => Response.json(ADMIN_ME) });

    renderApp('/admin/image-libraries/99');

    expect(await screen.findByText('画像ライブラリが見つかりません')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '画像ライブラリの一覧へ' })).toHaveAttribute(
      'href',
      '/admin/image-libraries',
    );
  });

  it('プロジェクトの詳細で、機能の「画像検索」と、利用できる画像ライブラリを保存する', async () => {
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/projects/1': () => Response.json(ADMIN_PROJECT),
      'GET /api/admin/projects/1/members': () => Response.json([]),
      'GET /api/admin/projects/1/llm-models': () => Response.json([]),
      'GET /api/admin/llm-models': () => Response.json([]),
      'GET /api/admin/projects/1/knowledge-bases': () => Response.json([]),
      'GET /api/admin/knowledge-bases': () => Response.json([]),
      'GET /api/admin/projects/1/image-models': () => Response.json([]),
      'GET /api/admin/image-models': () => Response.json([]),
      'GET /api/admin/projects/1/loras': () => Response.json([]),
      'GET /api/admin/loras': () => Response.json([]),
      'GET /api/admin/projects/1/image-libraries': () =>
        Response.json([projectImageLibrary(ARCHIVED_IMAGE_LIBRARY)]),
      'GET /api/admin/image-libraries': () =>
        Response.json([IMAGE_LIBRARY, ARCHIVED_IMAGE_LIBRARY]),
      'PUT /api/admin/projects/1/image-libraries': () =>
        Response.json([projectImageLibrary(IMAGE_LIBRARY)]),
      'PATCH /api/admin/projects/1': () =>
        Response.json({
          ...ADMIN_PROJECT,
          features: { ...ADMIN_PROJECT.features, image_search: true },
        }),
      'GET /api/admin/projects': () => Response.json([ADMIN_PROJECT]),
    });
    const user = userEvent.setup();

    renderApp('/admin/projects/1');

    // 機能の「画像検索」を有効にする
    await user.click(await screen.findByRole('checkbox', { name: '画像検索' }));
    await user.click(screen.getAllByRole('button', { name: '保存する' })[0]);
    await waitFor(() => expect(callsTo(fetchMock, 'PATCH /api/admin/projects/1')).toHaveLength(1));
    const [[, patch]] = callsTo(fetchMock, 'PATCH /api/admin/projects/1');
    expect(JSON.parse(String(patch?.body))).toEqual({ features: { image_search: true } });

    // 利用できる画像ライブラリ（画像検索が無効のときの注意は、保存した値で決まる）
    const section = (
      await screen.findByRole('heading', { level: 2, name: '利用できる画像ライブラリ' })
    ).closest('section') as HTMLElement;
    await user.click(await within(section).findByRole('checkbox', { name: 'キャラクター資料' }));
    await user.click(within(section).getByRole('checkbox', { name: '古い資料（アーカイブ済み）' }));
    await user.click(within(section).getByRole('button', { name: '保存する' }));

    expect(await within(section).findByText('保存しました')).toBeInTheDocument();
    const [[, put]] = callsTo(fetchMock, 'PUT /api/admin/projects/1/image-libraries');
    expect(JSON.parse(String(put?.body))).toEqual({ library_ids: [1] });
  });
});
