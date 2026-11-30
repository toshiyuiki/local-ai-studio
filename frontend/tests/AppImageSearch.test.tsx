import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { similarResponse } from './helpers/imageSearchFixtures';
import {
  MEMBER_ME,
  PROJECT_A,
  callsTo,
  projectResponse,
  renderApp,
  stubApi,
} from './helpers/mockApi';

// 画面全体のテスト：画像検索の主要な流れ（16_screen_image_search.md の「4.」）

const PROJECT = { ...PROJECT_A, features: { ...PROJECT_A.features, image_search: true } };

describe('画像検索', () => {
  it('サイドバーから画像検索を開き、画像を選んで検索し、結果を出す', async () => {
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json({ ...MEMBER_ME, projects: [PROJECT] }),
      'GET /api/projects/1': () =>
        Response.json({
          ...projectResponse(PROJECT),
          image_libraries: [{ id: 5, name: '試しの画像', description: '' }],
        }),
      'POST /api/projects/1/image-search': () => Response.json(similarResponse()),
    });
    const user = userEvent.setup();

    renderApp('/projects/1/images');
    const nav = await screen.findByRole('navigation', { name: '機能メニュー' });
    await user.click(await within(nav).findByRole('link', { name: '画像検索' }));

    expect(await screen.findByRole('heading', { level: 1, name: '画像検索' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '画像ライブラリ' })).toHaveValue('5');

    await user.click(screen.getByRole('radio', { name: '類似画像' }));
    const file = new File([new Uint8Array([1, 2, 3])], 'query.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText(/画像（JPEG・PNG・WebP、10MB まで）/), file);
    expect(await screen.findByRole('img', { name: '選んだ画像：query.png' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '検索する' }));

    expect(await screen.findByText('24 枚から探しました')).toBeInTheDocument();
    expect(screen.getByText('ほぼ同じ（スコア 0.80 以上）：1 枚')).toBeInTheDocument();
    const [[, init]] = callsTo(fetchMock, 'POST /api/projects/1/image-search');
    expect(JSON.parse(String(init?.body))).toEqual({
      library_id: 5,
      mode: 'similar',
      image: 'AQID',
      limit: 20,
    });
    const items = within(screen.getByRole('list', { name: '検索の結果' })).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('ほぼ同じ');
  });

  it('画像検索が無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(MEMBER_ME),
      'GET /api/projects/1': () => Response.json(projectResponse(PROJECT_A)),
    });

    renderApp('/projects/1/image-search');

    expect(await screen.findByRole('heading', { level: 1, name: '画像検索' })).toBeInTheDocument();
    expect(screen.getByText('この機能はこのプロジェクトでは使えません')).toBeInTheDocument();
  });
});
