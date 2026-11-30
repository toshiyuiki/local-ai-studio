import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ImageGeneration } from '../src/services/images/types';
import { LORA_LCM, MODEL_V15, imageGeneration, queuedGeneration } from './helpers/imageFixtures';
import { MEMBER_ME, PROJECT_B, projectResponse, renderApp, stubApi } from './helpers/mockApi';

// 画面全体のテスト：画像生成の主要な流れ（14_screen_image.md の「3.」）

describe('画像生成の画面', () => {
  it('入力して「生成する」を押すと、生成を作って一覧に出す', async () => {
    let generations: ImageGeneration[] = [imageGeneration({ id: 29, prompt: 'a dog' })];
    let createdBody: unknown = null;
    stubApi({
      'GET /api/auth/me': () => Response.json(MEMBER_ME),
      'GET /api/projects/2': () =>
        Response.json({
          ...projectResponse(PROJECT_B),
          image_models: [MODEL_V15],
          loras: [LORA_LCM],
        }),
      'GET /api/projects/2/image-generations': () => Response.json(generations),
      'POST /api/projects/2/image-generations': (init) => {
        createdBody = JSON.parse(String(init?.body));
        const created = queuedGeneration({ id: 30, prompt: 'a cat' });
        generations = [created, ...generations];
        return Response.json(created, { status: 201 });
      },
    });
    const user = userEvent.setup();

    renderApp('/projects/2/images');

    const list = await screen.findByRole('region', { name: '生成の一覧' });
    expect(await within(list).findByRole('img', { name: 'a dog' })).toHaveAttribute(
      'src',
      '/api/projects/2/generated-images/101',
    );

    await user.type(screen.getByLabelText('プロンプト'), 'a cat');
    await user.click(screen.getByRole('button', { name: '生成する' }));

    expect(await within(list).findByText('待ち（次に始まります）')).toBeInTheDocument();
    expect(createdBody).toMatchObject({ prompt: 'a cat', model: MODEL_V15, seed: null });
    // 入力はそのまま残る
    expect(screen.getByLabelText('プロンプト')).toHaveValue('a cat');
  });

  it('使える画像生成モデルがないときは、入力欄の代わりにその旨を出す', async () => {
    stubApi({
      'GET /api/auth/me': () => Response.json(MEMBER_ME),
      'GET /api/projects/2': () => Response.json(projectResponse(PROJECT_B)),
      'GET /api/projects/2/image-generations': () => Response.json([]),
    });

    renderApp('/projects/2/images');

    expect(
      await screen.findByText(
        'このプロジェクトで使える画像生成モデルがありません。管理者に設定を依頼してください',
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText('まだ画像を生成していません')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '生成する' })).not.toBeInTheDocument();
  });
});
