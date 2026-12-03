import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  createModel3dItem,
  deleteModel3dItem,
  fetchModel3dGuide,
  fetchModel3dItem,
  fetchModel3dItems,
  updateModel3dItemTitle,
} from '../../../src/services/model3d/model3dApi';
import { model3dFileUrl, model3dPath } from '../../../src/services/model3d/paths';
import { model3dQueryKeys } from '../../../src/services/model3d/queryKeys';
import { MUG_SCRIPT, model3dItem, model3dSummary } from '../../helpers/model3dFixtures';
import { callsTo, noContent, stubApi } from '../../helpers/mockApi';

describe('model3d/model3dApi', () => {
  it('自分の 3D モデルの一覧を GET で取得する', async () => {
    stubApi({
      'GET /api/projects/1/model3d-items': () => Response.json([model3dSummary()]),
    });

    await expect(fetchModel3dItems(1)).resolves.toEqual([model3dSummary()]);
  });

  it('3D モデルの情報を GET で取得する', async () => {
    stubApi({
      'GET /api/projects/1/model3d-items/12': () => Response.json(model3dItem()),
    });

    await expect(fetchModel3dItem(1, 12)).resolves.toEqual(model3dItem());
  });

  it('作るときは、本文を JSON で POST する', async () => {
    const fetchMock = stubApi({
      'POST /api/projects/1/model3d-items': () => Response.json(model3dItem(), { status: 201 }),
    });

    const request = { title: 'マグカップ', script: MUG_SCRIPT };
    await expect(createModel3dItem(1, request)).resolves.toEqual(model3dItem());
    const [[, init]] = callsTo(fetchMock, 'POST /api/projects/1/model3d-items');
    expect(JSON.parse(String(init?.body))).toEqual(request);
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('作れないときは ApiError（400 の detail を読める）', async () => {
    stubApi({
      'POST /api/projects/1/model3d-items': () =>
        Response.json({ detail: '台本にエラーがあります：line 2' }, { status: 400 }),
    });

    const error = await createModel3dItem(1, { script: 'x' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).detail).toBe('台本にエラーがあります：line 2');
  });

  it('名前の変更は PATCH で title を送る', async () => {
    const fetchMock = stubApi({
      'PATCH /api/projects/1/model3d-items/12': () => Response.json(model3dItem({ title: '机' })),
    });

    await expect(updateModel3dItemTitle(1, 12, '机')).resolves.toEqual(
      model3dItem({ title: '机' }),
    );
    const [[, init]] = callsTo(fetchMock, 'PATCH /api/projects/1/model3d-items/12');
    expect(JSON.parse(String(init?.body))).toEqual({ title: '机' });
  });

  it('削除は DELETE（204）', async () => {
    const fetchMock = stubApi({
      'DELETE /api/projects/1/model3d-items/12': () => noContent(),
    });

    await expect(deleteModel3dItem(1, 12)).resolves.toBeUndefined();
    expect(callsTo(fetchMock, 'DELETE /api/projects/1/model3d-items/12')).toHaveLength(1);
  });

  it('LLM 用の説明は、本文を文字列のまま返す', async () => {
    stubApi({
      'GET /api/projects/1/model3d-guide': () =>
        new Response('# Forma\nmug = cyl(...)', {
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
    });

    await expect(fetchModel3dGuide(1)).resolves.toBe('# Forma\nmug = cyl(...)');
  });

  it('LLM 用の説明を取れないときは ApiError（503 の detail を読める）', async () => {
    stubApi({
      'GET /api/projects/1/model3d-guide': () =>
        Response.json({ detail: '3D モデルを作るサービスに接続できません' }, { status: 503 }),
    });

    const error = await fetchModel3dGuide(1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(503);
    expect((error as ApiError).detail).toBe('3D モデルを作るサービスに接続できません');
  });

  it('画面・ファイルのアドレスと、問い合わせのキー', () => {
    expect(model3dPath(1)).toBe('/projects/1/model3d');
    expect(model3dPath(1, 12)).toBe('/projects/1/model3d/12');
    expect(model3dFileUrl(1, 12, 'preview')).toBe('/api/projects/1/model3d-items/12/preview');
    expect(model3dFileUrl(1, 12, 'glb')).toBe('/api/projects/1/model3d-items/12/glb');
    expect(model3dFileUrl(1, 12, 'stl')).toBe('/api/projects/1/model3d-items/12/stl');
    expect(model3dQueryKeys.items(1)).toEqual(['model3d', 1, 'items']);
    expect(model3dQueryKeys.item(1, 12)).toEqual(['model3d', 1, 'item', 12]);
  });
});
