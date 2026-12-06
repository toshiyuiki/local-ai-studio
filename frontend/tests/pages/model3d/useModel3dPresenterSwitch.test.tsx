import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useProjectOutletContext } from '../../../src/layouts/ProjectLayout/projectOutletContext';
import { useModel3dPresenter } from '../../../src/pages/model3d/useModel3dPresenter';
import { ClipboardError, copyText } from '../../../src/services/clipboard/clipboard';
import {
  createModel3dItem,
  deleteModel3dItem,
  fetchModel3dGuide,
  fetchModel3dItem,
  fetchModel3dItems,
} from '../../../src/services/model3d/model3dApi';
import type { Model3dItem } from '../../../src/services/model3d/types';
import { model3dQueryKeys } from '../../../src/services/model3d/queryKeys';
import type { ProjectResponse } from '../../../src/services/projects/types';
import { MUG_SCRIPT, model3dItem } from '../../helpers/model3dFixtures';
import { createTestQueryClient } from '../../helpers/queryClient';

// 送っている途中に、ほかのプロジェクトへ切り替えたとき・画面から外れたときの動き
// （画面は作り直されないため、前のプロジェクトの送信の結果で、移った先の画面を動かさない。18_screen_model3d.md の「2.」「7.」）

vi.mock('../../../src/layouts/ProjectLayout/projectOutletContext', () => ({
  useProjectOutletContext: vi.fn(),
}));
vi.mock('../../../src/services/model3d/model3dApi', () => ({
  fetchModel3dItems: vi.fn(),
  fetchModel3dItem: vi.fn(),
  createModel3dItem: vi.fn(),
  updateModel3dItemTitle: vi.fn(),
  deleteModel3dItem: vi.fn(),
  fetchModel3dGuide: vi.fn(),
}));
vi.mock('../../../src/services/clipboard/clipboard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/services/clipboard/clipboard')>()),
  copyText: vi.fn(),
}));

const PROJECT: ProjectResponse = {
  id: 1,
  name: 'Aプロジェクト',
  description: '',
  features: {
    chat: false,
    image: false,
    rag: false,
    image_search: false,
    model3d: true,
    sound: false,
    voice: false,
  },
  llm_models: [],
  knowledge_bases: [],
  image_models: [],
  loras: [],
  image_libraries: [],
};

function withProject(id: number) {
  vi.mocked(useProjectOutletContext).mockReturnValue({ project: { ...PROJECT, id } });
}

/** 画面の外（Routes の外）から、今のアドレスと画面の移動を見る */
const router: { pathname: string; navigate: (path: string) => void } = {
  pathname: '',
  navigate: () => {},
};

function RouterSpy() {
  const location = useLocation();
  const navigate = useNavigate();
  // 描き終えたあとに、テストから読めるところへ写す
  useEffect(() => {
    router.pathname = location.pathname;
    router.navigate = (path) => void navigate(path);
  }, [location.pathname, navigate]);
  return null;
}

/** 3D モデルの画面（/projects/:projectId/model3d/:itemId?）だけで Presenter を動かす。ほかのアドレスでは外れる */
function renderPresenter(path: string) {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <RouterSpy />
          <Routes>
            <Route path="/projects/:projectId/model3d/:itemId?" element={children} />
            <Route path="*" element={null} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
  }
  const hook = renderHook(() => useModel3dPresenter(), { wrapper: Wrapper });
  return { ...hook, queryClient, invalidate };
}

type Result = ReturnType<typeof renderPresenter>['result'];

const form = (result: Result) => result.current.viewProps.form;

/** 結果をあとで返す送信 */
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** プロジェクト 1 の画面を開き、一覧と、画面を開いたときに取る LLM 用の説明を読み込むまで待つ */
async function renderGuideReady() {
  const rendered = renderPresenter('/projects/1/model3d');
  await waitFor(() => expect(rendered.result.current.viewProps.list.status).toBeNull());
  await waitFor(() => expect(form(rendered.result).copyingGuide).toBe(false));
  return rendered;
}

/** プロジェクト 1 で台本を入れて「作る」を押し、送っている途中にする */
async function startCreate(result: Result) {
  await waitFor(() => expect(result.current.viewProps.list.status).toBeNull());
  act(() => form(result).onTitleChange('マグカップ'));
  act(() => form(result).onScriptChange(MUG_SCRIPT));
  act(() => form(result).onSubmit());
  await waitFor(() => expect(form(result).submitting).toBe(true));
}

/** プロジェクト 2 の 3D モデルの画面へ切り替える（画面は作り直されない） */
async function switchToProject2(result: Result) {
  withProject(2);
  act(() => router.navigate('/projects/2/model3d'));
  await waitFor(() => expect(router.pathname).toBe('/projects/2/model3d'));
  await waitFor(() => expect(result.current.viewProps.list.status).toBeNull());
}

describe('useModel3dPresenter（送っている途中の切り替え）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchModel3dItems).mockResolvedValue([]);
    vi.mocked(fetchModel3dGuide).mockResolvedValue('# Forma');
    vi.mocked(copyText).mockResolvedValue(undefined);
    vi.mocked(fetchModel3dItem).mockResolvedValue(model3dItem());
    withProject(1);
  });

  it('ほかのプロジェクトへ移ったら、台本の区画の入力・メッセージ・手でコピーするダイアログを捨てる', async () => {
    vi.mocked(createModel3dItem).mockRejectedValue(
      new ApiError(400, 'x', { detail: '台本にエラーがあります' }),
    );
    const { result } = renderPresenter('/projects/1/model3d');
    await waitFor(() => expect(result.current.viewProps.list.status).toBeNull());
    act(() => form(result).onScriptChange('box('));
    act(() => form(result).onSubmit());
    await waitFor(() => expect(form(result).scriptError).not.toBeNull());
    vi.mocked(copyText).mockRejectedValue(new ClipboardError());
    act(() => form(result).onCopyScriptError());
    await waitFor(() => expect(form(result).manualCopyText).not.toBeNull());

    await switchToProject2(result);

    expect(form(result).values).toEqual({ title: '', script: '' });
    expect(form(result).scriptError).toBeNull();
    expect(form(result).notice).toBeNull();
    expect(form(result).manualCopyText).toBeNull();
  });

  it('作っている途中に切り替えたら、移った先では押せる。成功しても詳細に移らず、キャッシュは送ったプロジェクトに入れる', async () => {
    const create = deferred<Model3dItem>();
    vi.mocked(createModel3dItem).mockReturnValue(create.promise);
    const { result, queryClient, invalidate } = renderPresenter('/projects/1/model3d');
    await startCreate(result);
    expect(createModel3dItem).toHaveBeenCalledWith(1, { title: 'マグカップ', script: MUG_SCRIPT });

    await switchToProject2(result);
    expect(form(result).submitting).toBe(false);

    await act(async () => create.resolve(model3dItem()));

    expect(router.pathname).toBe('/projects/2/model3d');
    expect(queryClient.getQueryData(model3dQueryKeys.item(1, 12))).toEqual(model3dItem());
    expect(queryClient.getQueryData(model3dQueryKeys.item(2, 12))).toBeUndefined();
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toContainEqual(
      model3dQueryKeys.items(1),
    );
    expect(form(result).submitting).toBe(false);
    expect(result.current.viewProps.detail).toBeNull();
  });

  it('作っている途中に切り替えたら、失敗しても移った先にエラーを出さない', async () => {
    const create = deferred<Model3dItem>();
    vi.mocked(createModel3dItem).mockReturnValue(create.promise);
    const { result } = renderPresenter('/projects/1/model3d');
    await startCreate(result);
    await switchToProject2(result);

    await act(async () =>
      create.reject(new ApiError(400, 'x', { detail: '台本にエラーがあります' })),
    );

    expect(form(result).scriptError).toBeNull();
    expect(form(result).sendError).toBeNull();
    expect(form(result).submitting).toBe(false);
  });

  it('作っている途中に画面から外れたら（チャットへ移るなど）、成功しても 3D モデルの画面へ戻さない', async () => {
    const create = deferred<Model3dItem>();
    vi.mocked(createModel3dItem).mockReturnValue(create.promise);
    const { result, queryClient } = renderPresenter('/projects/1/model3d');
    await startCreate(result);

    act(() => router.navigate('/projects/1/chat'));
    await waitFor(() => expect(router.pathname).toBe('/projects/1/chat'));
    await act(async () => create.resolve(model3dItem()));

    expect(router.pathname).toBe('/projects/1/chat');
    // キャッシュには入れる（あとで開いたときにすぐ出せる）
    expect(queryClient.getQueryData(model3dQueryKeys.item(1, 12))).toEqual(model3dItem());
  });

  it('削除の途中に切り替えたら、成功しても移った先の画面を動かさない', async () => {
    const remove = deferred<void>();
    vi.mocked(deleteModel3dItem).mockReturnValue(remove.promise);
    const { result, invalidate } = renderPresenter('/projects/1/model3d/12');
    await waitFor(() => expect(result.current.viewProps.detail?.item).not.toBeNull());
    act(() => result.current.viewProps.detail?.onDelete());
    act(() => result.current.viewProps.detail?.confirm?.onConfirm());
    await waitFor(() => expect(result.current.viewProps.detail?.deleting).toBe(true));

    // 切り替えた先でも詳細を開いている（別のプロジェクトの同じ ID）
    withProject(2);
    act(() => router.navigate('/projects/2/model3d/12'));
    await waitFor(() => expect(result.current.viewProps.detail?.item).not.toBeNull());
    expect(result.current.viewProps.detail?.deleting).toBe(false);

    await act(async () => remove.resolve());

    expect(router.pathname).toBe('/projects/2/model3d/12');
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toContainEqual(
      model3dQueryKeys.items(1),
    );
  });

  it('LLM 用の説明を押して取り直している途中に切り替えたら、移った先では押せる。取れても写さず、何も出さない', async () => {
    const guide = deferred<string>();
    vi.mocked(fetchModel3dGuide)
      .mockRejectedValueOnce(new ApiError(503, 'x'))
      .mockReturnValueOnce(guide.promise);
    const { result } = await renderGuideReady();
    act(() => form(result).onCopyGuide());
    await waitFor(() => expect(form(result).copyingGuide).toBe(true));

    await switchToProject2(result);
    await waitFor(() => expect(form(result).copyingGuide).toBe(false));

    await act(async () => guide.resolve('# Forma 1'));

    expect(copyText).not.toHaveBeenCalled();
    expect(form(result).notice).toBeNull();
    expect(form(result).manualCopyText).toBeNull();
  });

  it('写している途中に切り替えたら、写し終わっても移った先にお知らせ・ダイアログを出さない', async () => {
    const copy = deferred<void>();
    vi.mocked(copyText).mockReturnValue(copy.promise);
    const { result } = await renderGuideReady();
    act(() => form(result).onCopyGuide());
    expect(copyText).toHaveBeenCalledWith('# Forma');

    await switchToProject2(result);
    await act(async () => copy.reject(new ClipboardError()));

    expect(form(result).notice).toBeNull();
    expect(form(result).manualCopyText).toBeNull();
  });
});
