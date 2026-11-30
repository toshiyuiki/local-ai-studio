import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  cancelImageGeneration,
  createImageGeneration,
  deleteImageGeneration,
  fetchImageGenerations,
} from '../../../src/services/images/imagesApi';
import { generatedImageUrl } from '../../../src/services/images/paths';
import { imageQueryKeys } from '../../../src/services/images/queryKeys';
import type { ImageGenerationCreateRequest } from '../../../src/services/images/types';
import { imageGeneration, queuedGeneration } from '../../helpers/imageFixtures';
import { callsTo, noContent, stubApi } from '../../helpers/mockApi';

const REQUEST: ImageGenerationCreateRequest = {
  prompt: 'a cat',
  negative_prompt: '',
  model: 'v1-5.safetensors',
  loras: [],
  width: 512,
  height: 512,
  sampler: 'lcm',
  steps: 4,
  cfg: 1.5,
  seed: null,
  batch_size: 1,
};

describe('images/imagesApi', () => {
  it('自分の生成の一覧を GET で取得する', async () => {
    stubApi({
      'GET /api/projects/1/image-generations': () => Response.json([imageGeneration()]),
    });

    await expect(fetchImageGenerations(1)).resolves.toEqual([imageGeneration()]);
  });

  it('生成を作るときは、本文を JSON で POST する', async () => {
    const fetchMock = stubApi({
      'POST /api/projects/1/image-generations': () =>
        Response.json(queuedGeneration(), { status: 201 }),
    });

    await expect(createImageGeneration(1, REQUEST)).resolves.toEqual(queuedGeneration());
    const [[, init]] = callsTo(fetchMock, 'POST /api/projects/1/image-generations');
    expect(JSON.parse(String(init?.body))).toEqual(REQUEST);
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('生成を作れないときは ApiError（409 の detail を読める）', async () => {
    stubApi({
      'POST /api/projects/1/image-generations': () =>
        Response.json(
          { detail: '生成の待ちは 3 件までです。終わるまで待ってください' },
          { status: 409 },
        ),
    });

    const error = await createImageGeneration(1, REQUEST).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409 });
    expect((error as ApiError).detail).toBe('生成の待ちは 3 件までです。終わるまで待ってください');
  });

  it('取り消しは本文 {} で POST し、削除は DELETE する', async () => {
    const fetchMock = stubApi({
      'POST /api/projects/1/image-generations/30/cancel': () =>
        Response.json(imageGeneration({ status: 'canceled', images: [] })),
      'DELETE /api/projects/1/image-generations/30': () => noContent(),
    });

    await expect(cancelImageGeneration(1, 30)).resolves.toMatchObject({ status: 'canceled' });
    const [[, init]] = callsTo(fetchMock, 'POST /api/projects/1/image-generations/30/cancel');
    expect(JSON.parse(String(init?.body))).toEqual({});

    await expect(deleteImageGeneration(1, 30)).resolves.toBeUndefined();
    expect(callsTo(fetchMock, 'DELETE /api/projects/1/image-generations/30')).toHaveLength(1);
  });

  it('画像のアドレスと問い合わせのキー', () => {
    expect(generatedImageUrl(1, 101)).toBe('/api/projects/1/generated-images/101');
    expect(imageQueryKeys.generations(1)).toEqual(['images', 1, 'generations']);
  });
});
