import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useProjectOutletContext } from '../../../src/layouts/ProjectLayout/projectOutletContext';
import { useImageSearchPresenter } from '../../../src/pages/image-search/useImageSearchPresenter';
import { searchImages } from '../../../src/services/imageSearch/imageSearchApi';
import { NO_IMAGE_LIBRARY_MESSAGE } from '../../../src/services/imageSearch/librarySelection';
import type { ImageSearchResponse } from '../../../src/services/imageSearch/types';
import { projectQueryKeys } from '../../../src/services/projects/queryKeys';
import type { ProjectResponse } from '../../../src/services/projects/types';
import { characterResponse, similarResponse } from '../../helpers/imageSearchFixtures';
import { createTestQueryClient, createWrapper } from '../../helpers/queryClient';

vi.mock('../../../src/layouts/ProjectLayout/projectOutletContext', () => ({
  useProjectOutletContext: vi.fn(),
}));
// アドレスを作る関数はそのまま使い、検索だけを差し替える
vi.mock('../../../src/services/imageSearch/imageSearchApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/services/imageSearch/imageSearchApi')>()),
  searchImages: vi.fn(),
}));

const LIB_A = { id: 1, name: '試しの画像', description: '' };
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
  const hook = renderHook(() => useImageSearchPresenter(), {
    wrapper: createWrapper({}, queryClient),
  });
  return { ...hook, invalidate };
}

type Result = ReturnType<typeof renderPresenter>['result'];

function form(result: Result) {
  const value = result.current.viewProps.form;
  if (!value) throw new Error('条件の欄がありません');
  return value;
}

/** 画像のファイル（中身は [1, 2, 3]。base64 で「AQID」） */
function imageFile(name = 'query.png', type = 'image/png'): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type });
}

/** 画像を選び、読み込み終わるまで待つ */
async function selectImage(result: Result, file = imageFile()) {
  act(() => form(result).image.onFilesSelected([file]));
  await waitFor(() => expect(form(result).image.previewUrl).not.toBeNull());
}

/** 結果が出るまで待つ */
async function waitResults(result: Result) {
  await waitFor(() => expect(result.current.viewProps.results).not.toBeNull());
  return result.current.viewProps.results!;
}

/** 待っている処理（TanStack Query の呼び出しなど）を進める */
async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** 解決を待たせる Promise（検索中の状態を確かめるため） */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('useImageSearchPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    withProject();
    vi.mocked(searchImages).mockResolvedValue(characterResponse());
  });

  it('画像検索が無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を出す', () => {
    withProject({
      features: {
        chat: true,
        image: false,
        rag: false,
        image_search: false,
        model3d: false,
        sound: false,
        voice: false,
      },
    });
    const { result } = renderPresenter();

    expect(result.current.disabledViewProps).toEqual({
      title: '画像検索',
      message: 'この機能はこのプロジェクトでは使えません',
    });
  });

  it('使える画像ライブラリが 0 件なら、条件の欄を出さずに、その旨を出す', () => {
    withProject({ image_libraries: [] });
    const { result } = renderPresenter();

    expect(result.current.disabledViewProps).toBeNull();
    expect(result.current.viewProps.form).toBeNull();
    expect(result.current.viewProps.formUnavailableMessage).toBe(NO_IMAGE_LIBRARY_MESSAGE);
    expect(NO_IMAGE_LIBRARY_MESSAGE).toBe(
      '使える画像ライブラリがありません。管理者に連絡してください',
    );
  });

  it('ライブラリが 1 件なら選んだ状態にし、既定の種類は「同じキャラ」。画像を選ぶまで検索できない', () => {
    const { result } = renderPresenter();

    expect(form(result).libraryValue).toBe('1');
    expect(form(result).libraryOptions).toEqual([{ value: '1', label: '試しの画像' }]);
    expect(form(result).mode).toBe('character');
    expect(form(result).image.accept).toBe('.jpg,.jpeg,.png,.webp');
    expect(form(result).canSearch).toBe(false);
  });

  it('ライブラリが複数なら、選ぶまで検索できない', async () => {
    withProject({ image_libraries: [LIB_A, LIB_B] });
    const { result } = renderPresenter();
    await selectImage(result);

    expect(form(result).libraryValue).toBe('');
    expect(form(result).libraryOptions[0]).toEqual({ value: '', label: '選んでください' });
    expect(form(result).canSearch).toBe(false);

    act(() => form(result).onLibraryChange('2'));

    expect(form(result).libraryValue).toBe('2');
    expect(form(result).canSearch).toBe(true);
  });

  it('形式・大きさが違う画像は、画像の欄の下に理由を出し、検索できない', () => {
    const { result } = renderPresenter();

    act(() => form(result).image.onFilesSelected([imageFile('a.gif', 'image/gif')]));
    expect(form(result).image.error).toBe('JPEG・PNG・WebP の画像を選んでください');
    expect(form(result).image.previewUrl).toBeNull();
    expect(form(result).canSearch).toBe(false);

    const big = imageFile('big.png');
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 });
    act(() => form(result).image.onFilesSelected([big]));
    expect(form(result).image.error).toBe('10MB までの画像を選んでください');
  });

  it('画像を選ぶとプレビューを出し、検索すると base64 の画像で API を呼んで結果を出す', async () => {
    const pending = deferred<ImageSearchResponse>();
    vi.mocked(searchImages).mockReturnValue(pending.promise);
    const { result } = renderPresenter();
    await selectImage(result);

    expect(form(result).image.previewUrl).toBe('data:image/png;base64,AQID');
    expect(form(result).image.name).toBe('query.png');
    expect(form(result).image.error).toBeNull();
    expect(form(result).canSearch).toBe(true);

    act(() => form(result).onSubmit());

    await waitFor(() => expect(form(result).searching).toBe(true));
    expect(searchImages).toHaveBeenCalledWith(3, {
      library_id: 1,
      mode: 'character',
      image: 'AQID',
      limit: 20,
    });

    await act(async () => pending.resolve(characterResponse()));

    const results = await waitResults(result);
    expect(form(result).searching).toBe(false);
    expect(results.summary).toEqual({ searched: '24 枚から探しました', nearDuplicates: null });
    expect(results.emptyMessage).toBeNull();
    expect(results.items.map((item) => [item.rank, item.name, item.score])).toEqual([
      [1, 'chara_01.png', '0.934'],
      [2, 'b.png', '0.710'],
    ]);
    expect(results.items[0].thumbnailUrl).toBe('/api/projects/3/library-images/7/thumbnail');
  });

  it('比べた画像が 0 枚なら「登録された画像がありません」', async () => {
    vi.mocked(searchImages).mockResolvedValue(characterResponse([], 0));
    const { result } = renderPresenter();
    await selectImage(result);

    act(() => form(result).onSubmit());

    const results = await waitResults(result);
    expect(results.emptyMessage).toBe('登録された画像がありません');
    expect(results.summary.searched).toBe('0 枚から探しました');
  });

  it('検索したあとに種類を切り替えたら、同じ画像で検索し直し、「ほぼ同じ」の印を付ける', async () => {
    const { result } = renderPresenter();
    await selectImage(result);
    act(() => form(result).onSubmit());
    await waitResults(result);

    vi.mocked(searchImages).mockResolvedValue(similarResponse());
    act(() => form(result).onModeChange('similar'));

    expect(form(result).mode).toBe('similar');
    // 検索の呼び出しは TanStack Query が少し遅れて行う
    await waitFor(() => expect(searchImages).toHaveBeenCalledTimes(2));
    expect(vi.mocked(searchImages).mock.calls[1]).toEqual([
      3,
      { library_id: 1, mode: 'similar', image: 'AQID', limit: 20 },
    ]);
    await waitFor(() =>
      expect(result.current.viewProps.results?.summary.nearDuplicates).toBe(
        'ほぼ同じ（スコア 0.80 以上）：1 枚',
      ),
    );
    expect(result.current.viewProps.results?.items.map((item) => item.isNearDuplicate)).toEqual([
      true,
      false,
    ]);
  });

  it('検索する前に種類を切り替えても、検索しない', async () => {
    const { result } = renderPresenter();
    await selectImage(result);

    act(() => form(result).onModeChange('similar'));

    expect(form(result).mode).toBe('similar');
    await flush();
    expect(searchImages).not.toHaveBeenCalled();
  });

  it('ライブラリを変えたら、前の結果を消す（種類を切り替えても検索し直さない）', async () => {
    withProject({ image_libraries: [LIB_A, LIB_B] });
    const { result } = renderPresenter();
    await selectImage(result);
    act(() => form(result).onLibraryChange('1'));
    act(() => form(result).onSubmit());
    await waitResults(result);

    act(() => form(result).onLibraryChange('2'));

    expect(result.current.viewProps.results).toBeNull();
    act(() => form(result).onModeChange('similar'));
    await flush();
    expect(searchImages).toHaveBeenCalledTimes(1);
  });

  it('画像を変えたら、前の結果を消す', async () => {
    const { result } = renderPresenter();
    await selectImage(result);
    act(() => form(result).onSubmit());
    await waitResults(result);

    act(() => form(result).image.onFilesSelected([imageFile('other.jpg', 'image/jpeg')]));

    expect(result.current.viewProps.results).toBeNull();
    await waitFor(() => expect(form(result).image.previewUrl).toBe('data:image/jpeg;base64,AQID'));
  });

  it('検索中に画像を変えたら、前の検索の結果は出さない', async () => {
    const pending = deferred<ImageSearchResponse>();
    vi.mocked(searchImages).mockReturnValue(pending.promise);
    const { result } = renderPresenter();
    await selectImage(result);
    act(() => form(result).onSubmit());
    await waitFor(() => expect(form(result).searching).toBe(true));

    await selectImage(result, imageFile('other.png'));
    // 前のリクエストが終わるまでは、検索中のまま（同時のリクエストを増やさない）
    expect(form(result).searching).toBe(true);
    await act(async () => pending.resolve(characterResponse()));

    expect(result.current.viewProps.results).toBeNull();
    expect(form(result).searching).toBe(false);
  });

  it('検索中は種類を切り替えない（同時に 2 つの検索を送らない）', async () => {
    const pending = deferred<ImageSearchResponse>();
    vi.mocked(searchImages).mockReturnValue(pending.promise);
    const { result } = renderPresenter();
    await selectImage(result);
    act(() => form(result).onSubmit());
    await waitFor(() => expect(form(result).searching).toBe(true));

    act(() => form(result).onModeChange('similar'));
    expect(form(result).mode).toBe('character');
    expect(searchImages).toHaveBeenCalledTimes(1);

    await act(async () => pending.resolve(characterResponse()));
    expect(form(result).searching).toBe(false);
    expect(searchImages).toHaveBeenCalledTimes(1);

    // 検索が終わったら、また切り替えられて、同じ画像で検索し直す
    vi.mocked(searchImages).mockResolvedValue(similarResponse());
    act(() => form(result).onModeChange('similar'));
    expect(form(result).mode).toBe('similar');
    await waitFor(() => expect(searchImages).toHaveBeenCalledTimes(2));
  });

  it('400（使えないライブラリ）は API のメッセージを出し、プロジェクトの情報を取り直す', async () => {
    vi.mocked(searchImages).mockRejectedValue(
      new ApiError(400, 'API エラー（400）', { detail: 'この画像ライブラリは使えません' }),
    );
    const { result, invalidate } = renderPresenter();
    await selectImage(result);

    act(() => form(result).onSubmit());

    await waitFor(() =>
      expect(result.current.viewProps.searchError).toBe('この画像ライブラリは使えません'),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: projectQueryKeys.detail(3) });
    expect(result.current.viewProps.results).toBeNull();
  });

  it('403 は「この機能はこのプロジェクトでは使えません」を出し、プロジェクトの情報を取り直す', async () => {
    vi.mocked(searchImages).mockRejectedValue(
      new ApiError(403, 'API エラー（403）', {
        detail: 'この機能はこのプロジェクトでは使えません',
      }),
    );
    const { result, invalidate } = renderPresenter();
    await selectImage(result);

    act(() => form(result).onSubmit());

    await waitFor(() =>
      expect(result.current.viewProps.searchError).toBe('この機能はこのプロジェクトでは使えません'),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: projectQueryKeys.detail(3) });
  });

  it('503 は「画像の特徴を作るサービスに接続できません」を出す。検索し直すとエラーを消す', async () => {
    vi.mocked(searchImages).mockRejectedValueOnce(
      new ApiError(503, 'API エラー（503）', {
        detail: '画像の特徴を作るサービスに接続できません',
      }),
    );
    const { result, invalidate } = renderPresenter();
    await selectImage(result);

    act(() => form(result).onSubmit());

    await waitFor(() =>
      expect(result.current.viewProps.searchError).toBe('画像の特徴を作るサービスに接続できません'),
    );
    expect(invalidate).not.toHaveBeenCalled();

    act(() => form(result).onSubmit());
    expect(result.current.viewProps.searchError).toBeNull();
    await waitResults(result);
  });

  it('結果のサムネイルを押すと、元の画像を問い合わせの画像と並べて出し、閉じられる', async () => {
    const { result } = renderPresenter();
    await selectImage(result);
    act(() => form(result).onSubmit());
    const results = await waitResults(result);

    act(() => results.onPreview(8));

    expect(result.current.viewProps.preview).toMatchObject({
      name: 'b.png',
      originalUrl: '/api/projects/3/library-images/8/original',
      queryUrl: 'data:image/png;base64,AQID',
    });

    act(() => result.current.viewProps.preview?.onClose());
    expect(result.current.viewProps.preview).toBeNull();
  });

  it('割り当てを外されて、検索したライブラリが選べなくなったら、結果を出さない', async () => {
    const { result, rerender } = renderPresenter();
    await selectImage(result);
    act(() => form(result).onSubmit());
    await waitResults(result);

    withProject({ image_libraries: [LIB_B] });
    rerender();

    expect(form(result).libraryValue).toBe('2');
    expect(result.current.viewProps.results).toBeNull();
    // 残ったライブラリが自動で選ばれても、種類を切り替えただけでは検索し直さない
    act(() => form(result).onModeChange('similar'));
    await flush();
    expect(searchImages).toHaveBeenCalledTimes(1);
  });

  it('割り当てを外されて残りのライブラリが選ばれたら、前の検索のエラーも消す', async () => {
    vi.mocked(searchImages).mockRejectedValue(
      new ApiError(503, 'API エラー（503）', {
        detail: '画像の特徴を作るサービスに接続できません',
      }),
    );
    const { result, rerender } = renderPresenter();
    await selectImage(result);
    act(() => form(result).onSubmit());
    await waitFor(() => expect(result.current.viewProps.searchError).not.toBeNull());

    withProject({ image_libraries: [LIB_B] });
    rerender();

    expect(result.current.viewProps.searchError).toBeNull();
  });

  it('ほかのプロジェクトへ移ったら、画像と結果を捨てる', async () => {
    const { result, rerender } = renderPresenter();
    await selectImage(result);
    act(() => form(result).onSubmit());
    await waitResults(result);

    withProject({ id: 4 });
    rerender();

    expect(form(result).image.previewUrl).toBeNull();
    expect(result.current.viewProps.results).toBeNull();
  });
});
