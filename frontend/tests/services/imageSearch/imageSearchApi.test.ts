import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  fetchProjectLibraryImages,
  projectLibraryImageOriginalUrl,
  projectLibraryImageThumbnailUrl,
  searchImages,
} from '../../../src/services/imageSearch/imageSearchApi';
import type {
  ImageSearchRequest,
  ImageSearchResponse,
} from '../../../src/services/imageSearch/types';
import { callsTo, stubApi } from '../../helpers/mockApi';

const REQUEST: ImageSearchRequest = { library_id: 1, mode: 'similar', image: 'AQID', limit: 20 };

const RESPONSE: ImageSearchResponse = {
  mode: 'similar',
  threshold: 0.8,
  searched_count: 24,
  results: [
    {
      image_id: 7,
      name: 'chara_01.png',
      width: 1200,
      height: 1600,
      score: 0.934,
      is_near_duplicate: true,
    },
  ],
};

describe('imageSearch/imageSearchApi', () => {
  it('検索は、本文を JSON で POST し、結果を返す', async () => {
    const fetchMock = stubApi({
      'POST /api/projects/3/image-search': () => Response.json(RESPONSE),
    });

    await expect(searchImages(3, REQUEST)).resolves.toEqual(RESPONSE);
    const [[, init]] = callsTo(fetchMock, 'POST /api/projects/3/image-search');
    expect(JSON.parse(String(init?.body))).toEqual(REQUEST);
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('検索できないときは ApiError（503 の detail を読める）', async () => {
    stubApi({
      'POST /api/projects/3/image-search': () =>
        Response.json({ detail: '画像の特徴を作るサービスに接続できません' }, { status: 503 }),
    });

    const error = await searchImages(3, REQUEST).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(503);
    expect((error as ApiError).detail).toBe('画像の特徴を作るサービスに接続できません');
  });

  it('ライブラリの画像のサムネイル・元の画像のアドレス（プロジェクトのメンバー向け）', () => {
    expect(projectLibraryImageThumbnailUrl(3, 7)).toBe(
      '/api/projects/3/library-images/7/thumbnail',
    );
    expect(projectLibraryImageOriginalUrl(3, 7)).toBe('/api/projects/3/library-images/7/original');
  });

  it('画像ライブラリの画像の一覧は、ライブラリごとのパスを GET し、一覧を返す', async () => {
    const images = [
      {
        id: 7,
        name: 'chara_01.png',
        width: 1200,
        height: 1600,
        created_at: '2026-11-25T10:00:00Z',
      },
    ];
    const fetchMock = stubApi({
      'GET /api/projects/3/image-libraries/5/images': () => Response.json(images),
    });

    await expect(fetchProjectLibraryImages(3, 5)).resolves.toEqual(images);
    expect(callsTo(fetchMock, 'GET /api/projects/3/image-libraries/5/images')).toHaveLength(1);
  });

  it('画像ライブラリの画像の一覧を読めないときは ApiError（404）', async () => {
    stubApi({
      'GET /api/projects/3/image-libraries/5/images': () =>
        Response.json({ detail: '画像ライブラリが見つかりません' }, { status: 404 }),
    });

    const error = await fetchProjectLibraryImages(3, 5).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(404);
  });
});
