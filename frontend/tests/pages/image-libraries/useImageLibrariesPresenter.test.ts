import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useProjectOutletContext } from '../../../src/layouts/ProjectLayout/projectOutletContext';
import { LIBRARY_UNAVAILABLE_MESSAGE } from '../../../src/pages/image-libraries/imageLibrariesModel';
import { useImageLibrariesPresenter } from '../../../src/pages/image-libraries/useImageLibrariesPresenter';
import { fetchProjectLibraryImages } from '../../../src/services/imageSearch/imageSearchApi';
import { NO_IMAGE_LIBRARY_MESSAGE } from '../../../src/services/imageSearch/librarySelection';
import { projectQueryKeys } from '../../../src/services/projects/queryKeys';
import type { ProjectResponse } from '../../../src/services/projects/types';
import { projectLibraryImage } from '../../helpers/imageSearchFixtures';
import { createTestQueryClient, createWrapper } from '../../helpers/queryClient';

vi.mock('../../../src/layouts/ProjectLayout/projectOutletContext', () => ({
  useProjectOutletContext: vi.fn(),
}));
// アドレスを作る関数はそのまま使い、一覧の取得だけを差し替える
vi.mock('../../../src/services/imageSearch/imageSearchApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/services/imageSearch/imageSearchApi')>()),
  fetchProjectLibraryImages: vi.fn(),
}));

const LIB_A = { id: 1, name: '試しの画像', description: '試しに登録した画像' };
const LIB_B = { id: 2, name: '社内の資料', description: '' };

const PROJECT: ProjectResponse = {
  id: 3,
  name: 'Aプロジェクト',
  description: '',
  features: {
    chat: false,
    image: false,
    rag: false,
    image_search: true,
    model3d: false,
    sound: false,
    voice: false,
  },
  llm_models: [],
  knowledge_bases: [],
  image_models: [],
  loras: [],
  image_libraries: [LIB_A],
};

/** ProjectLayout が渡すプロジェクトを決める */
function withProject(overrides: Partial<ProjectResponse> = {}) {
  vi.mocked(useProjectOutletContext).mockReturnValue({ project: { ...PROJECT, ...overrides } });
}

function renderPresenter() {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const hook = renderHook(() => useImageLibrariesPresenter(), {
    wrapper: createWrapper({}, queryClient),
  });
  return { ...hook, invalidate };
}

type Result = ReturnType<typeof renderPresenter>['result'];

/** 画像の一覧が読み込めるまで待つ */
async function waitLoaded(result: Result) {
  await waitFor(() => expect(result.current.viewProps.images?.status).toBeNull());
  return result.current.viewProps.images!;
}

const IMAGES = [
  projectLibraryImage(),
  projectLibraryImage({ id: 8, name: 'b.png', width: 800, height: 600 }),
];

describe('useImageLibrariesPresenter', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    withProject();
    vi.mocked(fetchProjectLibraryImages).mockResolvedValue(IMAGES);
  });

  it('画像検索が無効なら「この機能はこのプロジェクトでは使えません」で、一覧を読み込まない', () => {
    withProject({ features: { ...PROJECT.features, image_search: false } });

    const { result } = renderPresenter();

    expect(result.current.disabledViewProps).toEqual({
      title: '画像ライブラリ',
      message: 'この機能はこのプロジェクトでは使えません',
    });
    expect(fetchProjectLibraryImages).not.toHaveBeenCalled();
  });

  it('ライブラリが 0 件なら、選択欄も一覧も出さず、その旨を出す', () => {
    withProject({ image_libraries: [] });

    const { result } = renderPresenter();

    expect(result.current.disabledViewProps).toBeNull();
    expect(result.current.viewProps.library).toBeNull();
    expect(result.current.viewProps.images).toBeNull();
    expect(result.current.viewProps.noLibraryMessage).toBe(NO_IMAGE_LIBRARY_MESSAGE);
    expect(fetchProjectLibraryImages).not.toHaveBeenCalled();
  });

  it('ライブラリが 1 件なら選んだ状態にし、説明・件数・画像を出す', async () => {
    const { result } = renderPresenter();

    expect(result.current.viewProps.library).toMatchObject({
      options: [{ value: '1', label: '試しの画像' }],
      value: '1',
      description: '試しに登録した画像',
    });
    const images = await waitLoaded(result);
    expect(fetchProjectLibraryImages).toHaveBeenCalledWith(3, 1);
    expect(images.countText).toBe('2 枚');
    expect(images.items.map((item) => item.name)).toEqual(['chara_01.png', 'b.png']);
    expect(images.items[0].thumbnailUrl).toBe('/api/projects/3/library-images/7/thumbnail');
  });

  it('ライブラリが複数なら最初は選ばず、選ぶと一覧を読み込む', async () => {
    withProject({ image_libraries: [LIB_A, LIB_B] });

    const { result } = renderPresenter();

    expect(result.current.viewProps.library?.value).toBe('');
    expect(result.current.viewProps.library?.options[0]).toEqual({
      value: '',
      label: '選んでください',
    });
    expect(result.current.viewProps.images).toBeNull();
    expect(fetchProjectLibraryImages).not.toHaveBeenCalled();

    act(() => result.current.viewProps.library?.onChange('2'));

    expect(result.current.viewProps.library?.value).toBe('2');
    expect(result.current.viewProps.library?.description).toBeNull();
    await waitLoaded(result);
    expect(fetchProjectLibraryImages).toHaveBeenCalledWith(3, 2);
  });

  it('一覧はライブラリごとにキャッシュする（戻したときに取り直さずに出す）', async () => {
    withProject({ image_libraries: [LIB_A, LIB_B] });
    vi.mocked(fetchProjectLibraryImages).mockImplementation(async (_projectId, libraryId) =>
      libraryId === 1 ? IMAGES : [projectLibraryImage({ id: 9, name: 'c.png' })],
    );
    const { result } = renderPresenter();

    act(() => result.current.viewProps.library?.onChange('1'));
    await waitLoaded(result);
    act(() => result.current.viewProps.library?.onChange('2'));
    await waitFor(() => expect(result.current.viewProps.images?.countText).toBe('1 枚'));
    act(() => result.current.viewProps.library?.onChange('1'));

    // キャッシュがあるので、すぐに 1 の一覧を出す
    expect(result.current.viewProps.images?.status).toBeNull();
    expect(result.current.viewProps.images?.countText).toBe('2 枚');
  });

  it('画像がないときは 0 枚で、空の文言を渡す', async () => {
    vi.mocked(fetchProjectLibraryImages).mockResolvedValue([]);

    const { result } = renderPresenter();

    const images = await waitLoaded(result);
    expect(images.countText).toBe('0 枚');
    expect(images.items).toEqual([]);
    expect(images.emptyMessage).toBe('画像がありません');
  });

  it('サムネイルを押すと、元の画像のダイアログ（名前・大きさ）を出し、閉じると消す', async () => {
    const { result } = renderPresenter();
    await waitLoaded(result);

    act(() => result.current.viewProps.images?.onPreview(8));

    expect(result.current.viewProps.preview).toMatchObject({
      name: 'b.png',
      sizeText: '800×600',
      originalUrl: '/api/projects/3/library-images/8/original',
    });

    act(() => result.current.viewProps.preview?.onClose());
    expect(result.current.viewProps.preview).toBeNull();
  });

  it('ライブラリを選び直すと、ダイアログを閉じる', async () => {
    withProject({ image_libraries: [LIB_A, LIB_B] });
    const { result } = renderPresenter();
    act(() => result.current.viewProps.library?.onChange('1'));
    await waitLoaded(result);
    act(() => result.current.viewProps.images?.onPreview(7));
    expect(result.current.viewProps.preview).not.toBeNull();

    act(() => result.current.viewProps.library?.onChange('2'));

    expect(result.current.viewProps.preview).toBeNull();
  });

  it('ほかのプロジェクトへ移ったら、選んだライブラリを捨てる', async () => {
    withProject({ image_libraries: [LIB_A, LIB_B] });
    const { result, rerender } = renderPresenter();
    act(() => result.current.viewProps.library?.onChange('2'));
    expect(result.current.viewProps.library?.value).toBe('2');

    withProject({ id: 4, image_libraries: [LIB_A, LIB_B] });
    rerender();

    expect(result.current.viewProps.library?.value).toBe('');
    expect(result.current.viewProps.images).toBeNull();
  });

  it('404 なら「この画像ライブラリは使えません」と出し、プロジェクトの情報を取り直す', async () => {
    vi.mocked(fetchProjectLibraryImages).mockRejectedValue(
      new ApiError(404, 'API エラー（404）', { detail: '画像ライブラリが見つかりません' }),
    );

    const { result, invalidate } = renderPresenter();

    await waitFor(() =>
      expect(result.current.viewProps.images?.status).toEqual({
        kind: 'unavailable',
        message: LIBRARY_UNAVAILABLE_MESSAGE,
      }),
    );
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: projectQueryKeys.detail(3) }),
    );
  });

  it('403 なら「この機能はこのプロジェクトでは使えません」と出し、プロジェクトの情報を取り直す', async () => {
    vi.mocked(fetchProjectLibraryImages).mockRejectedValue(
      new ApiError(403, 'API エラー（403）', {
        detail: 'この機能はこのプロジェクトでは使えません',
      }),
    );

    const { result, invalidate } = renderPresenter();

    await waitFor(() =>
      expect(result.current.viewProps.images?.status).toEqual({
        kind: 'forbidden',
        message: 'この機能はこのプロジェクトでは使えません',
      }),
    );
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: projectQueryKeys.detail(3) }),
    );
  });

  it('そのほかのエラーは文言を出し、プロジェクトの情報は取り直さない。「再読み込み」で取り直す', async () => {
    vi.mocked(fetchProjectLibraryImages).mockRejectedValueOnce(
      new ApiError(500, 'API エラー（500）'),
    );

    const { result, invalidate } = renderPresenter();

    await waitFor(() =>
      expect(result.current.viewProps.images?.status).toEqual({
        kind: 'error',
        message: '画像の一覧を読み込めませんでした（500）',
      }),
    );
    expect(invalidate).not.toHaveBeenCalled();

    act(() => result.current.viewProps.images?.onReload());

    const images = await waitLoaded(result);
    expect(images.countText).toBe('2 枚');
    expect(fetchProjectLibraryImages).toHaveBeenCalledTimes(2);
  });
});
