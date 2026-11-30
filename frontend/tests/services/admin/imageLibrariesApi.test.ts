import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  createImageLibrary,
  createLibraryImage,
  deleteLibraryImage,
  fetchImageLibraries,
  fetchImageLibrary,
  fetchLibraryImages,
  fetchProjectImageLibraries,
  libraryImageOriginalUrl,
  libraryImageThumbnailUrl,
  retryLibraryImage,
  updateImageLibrary,
  updateProjectImageLibraries,
} from '../../../src/services/admin/imageLibrariesApi';
import {
  IMAGE_LIBRARY,
  LIBRARY_IMAGE_READY,
  libraryImage,
  projectImageLibrary,
} from '../../helpers/adminFixtures';
import { callsTo, noContent, stubApi } from '../../helpers/mockApi';

/** 送った本文（JSON）を読む */
function sentBody(fetchMock: ReturnType<typeof stubApi>, key: string): unknown {
  const [[, init]] = callsTo(fetchMock, key);
  expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  return JSON.parse(String(init?.body));
}

describe('admin/imageLibrariesApi', () => {
  it('画像ライブラリの一覧・情報・画像の一覧・割り当てを GET で取得する', async () => {
    stubApi({
      'GET /api/admin/image-libraries': () => Response.json([IMAGE_LIBRARY]),
      'GET /api/admin/image-libraries/1': () => Response.json(IMAGE_LIBRARY),
      'GET /api/admin/image-libraries/1/images': () => Response.json([LIBRARY_IMAGE_READY]),
      'GET /api/admin/projects/3/image-libraries': () =>
        Response.json([projectImageLibrary(IMAGE_LIBRARY)]),
    });

    await expect(fetchImageLibraries()).resolves.toEqual([IMAGE_LIBRARY]);
    await expect(fetchImageLibrary(1)).resolves.toEqual(IMAGE_LIBRARY);
    await expect(fetchLibraryImages(1)).resolves.toEqual([LIBRARY_IMAGE_READY]);
    await expect(fetchProjectImageLibraries(3)).resolves.toEqual([
      projectImageLibrary(IMAGE_LIBRARY),
    ]);
  });

  it('fetchImageLibrary は、画像ライブラリがないとき 404 の ApiError', async () => {
    stubApi({});
    await expect(fetchImageLibrary(9)).rejects.toBeInstanceOf(ApiError);
    await expect(fetchImageLibrary(9)).rejects.toMatchObject({ status: 404 });
  });

  it('createImageLibrary は POST、updateImageLibrary は PATCH で、本文を JSON で送る', async () => {
    const fetchMock = stubApi({
      'POST /api/admin/image-libraries': () => Response.json(IMAGE_LIBRARY, { status: 201 }),
      'PATCH /api/admin/image-libraries/1': () => Response.json(IMAGE_LIBRARY),
    });

    await createImageLibrary({ name: 'キャラクター資料', description: '' });
    await updateImageLibrary(1, { is_archived: true });

    expect(sentBody(fetchMock, 'POST /api/admin/image-libraries')).toEqual({
      name: 'キャラクター資料',
      description: '',
    });
    expect(sentBody(fetchMock, 'PATCH /api/admin/image-libraries/1')).toEqual({
      is_archived: true,
    });
  });

  it('createLibraryImage は、名前と base64 を JSON で POST する', async () => {
    const pending = libraryImage({ status: 'pending', width: null, height: null });
    const fetchMock = stubApi({
      'POST /api/admin/image-libraries/1/images': () => Response.json(pending, { status: 201 }),
    });

    await expect(createLibraryImage(1, { name: 'a.png', data: 'iVBORw0KGgo=' })).resolves.toEqual(
      pending,
    );
    expect(sentBody(fetchMock, 'POST /api/admin/image-libraries/1/images')).toEqual({
      name: 'a.png',
      data: 'iVBORw0KGgo=',
    });
  });

  it('createLibraryImage は、409 のとき API のメッセージを持つ ApiError', async () => {
    stubApi({
      'POST /api/admin/image-libraries/1/images': () =>
        Response.json({ detail: '同じ名前の画像がすでにあります' }, { status: 409 }),
    });
    await expect(createLibraryImage(1, { name: 'a.png', data: 'AA==' })).rejects.toMatchObject({
      status: 409,
      detail: '同じ名前の画像がすでにあります',
    });
  });

  it('deleteLibraryImage は DELETE、retryLibraryImage は {} を POST する', async () => {
    const fetchMock = stubApi({
      'DELETE /api/admin/image-libraries/1/images/7': () => noContent(),
      'POST /api/admin/image-libraries/1/images/7/retry': () =>
        Response.json(libraryImage({ status: 'pending' })),
    });

    await expect(deleteLibraryImage(1, 7)).resolves.toBeUndefined();
    await expect(retryLibraryImage(1, 7)).resolves.toMatchObject({ status: 'pending' });
    expect(callsTo(fetchMock, 'DELETE /api/admin/image-libraries/1/images/7')).toHaveLength(1);
    expect(sentBody(fetchMock, 'POST /api/admin/image-libraries/1/images/7/retry')).toEqual({});
  });

  it('updateProjectImageLibraries は、library_ids を PUT で送る', async () => {
    const fetchMock = stubApi({
      'PUT /api/admin/projects/3/image-libraries': () =>
        Response.json([projectImageLibrary(IMAGE_LIBRARY)]),
    });

    await updateProjectImageLibraries(3, [1, 4]);

    expect(sentBody(fetchMock, 'PUT /api/admin/projects/3/image-libraries')).toEqual({
      library_ids: [1, 4],
    });
  });

  it('サムネイル・元の画像のアドレスを作る（<img> で読む）', () => {
    expect(libraryImageThumbnailUrl(1, 7)).toBe('/api/admin/image-libraries/1/images/7/thumbnail');
    expect(libraryImageOriginalUrl(1, 7)).toBe('/api/admin/image-libraries/1/images/7/original');
  });
});
