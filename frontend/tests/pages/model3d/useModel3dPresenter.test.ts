import { act, renderHook, waitFor } from '@testing-library/react';
import { useLocation, useNavigate } from 'react-router';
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
  updateModel3dItemTitle,
} from '../../../src/services/model3d/model3dApi';
import { model3dQueryKeys } from '../../../src/services/model3d/queryKeys';
import { projectQueryKeys } from '../../../src/services/projects/queryKeys';
import type { ProjectResponse } from '../../../src/services/projects/types';
import { MUG_SCRIPT, model3dItem, model3dSummary } from '../../helpers/model3dFixtures';
import { createTestQueryClient, createWrapper } from '../../helpers/queryClient';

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

function withProject(overrides: Partial<ProjectResponse> = {}) {
  vi.mocked(useProjectOutletContext).mockReturnValue({ project: { ...PROJECT, ...overrides } });
}

function renderPresenter(path = '/projects/1/model3d') {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const hook = renderHook(
    () => ({ presenter: useModel3dPresenter(), location: useLocation(), navigate: useNavigate() }),
    {
      wrapper: createWrapper(
        { pattern: '/projects/:projectId/model3d/:itemId?', path },
        queryClient,
      ),
    },
  );
  return { ...hook, invalidate, queryClient };
}

type Result = ReturnType<typeof renderPresenter>['result'];

const view = (result: Result) => result.current.presenter.viewProps;
const form = (result: Result) => view(result).form;

function detail(result: Result) {
  const value = view(result).detail;
  if (!value) throw new Error('詳細がありません');
  return value;
}

/** 一覧を読み込むまで待つ */
async function renderLoaded(path?: string) {
  const rendered = renderPresenter(path);
  await waitFor(() => expect(view(rendered.result).list.status).toBeNull());
  return rendered;
}

/** 詳細を読み込むまで待つ */
async function renderDetail(path = '/projects/1/model3d/12') {
  const rendered = await renderLoaded(path);
  await waitFor(() => expect(detail(rendered.result).item).not.toBeNull());
  return rendered;
}

function typeScript(result: Result, title: string, script: string) {
  act(() => form(result).onTitleChange(title));
  act(() => form(result).onScriptChange(script));
}

function invalidatedKeys(invalidate: ReturnType<typeof renderPresenter>['invalidate']) {
  return invalidate.mock.calls.map(([filters]) => filters?.queryKey);
}

describe('useModel3dPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchModel3dItems).mockResolvedValue([]);
    vi.mocked(fetchModel3dItem).mockResolvedValue(model3dItem());
    vi.mocked(copyText).mockResolvedValue(undefined);
    vi.mocked(fetchModel3dGuide).mockResolvedValue('# Forma の説明');
    withProject();
  });

  it('3D モデルが無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を出し、一覧を取得しない', () => {
    withProject({ features: { ...PROJECT.features, model3d: false } });
    const { result } = renderPresenter();

    expect(result.current.presenter.disabledViewProps).toEqual({
      title: '3D モデル',
      message: 'この機能はこのプロジェクトでは使えません',
    });
    expect(fetchModel3dItems).not.toHaveBeenCalled();
  });

  describe('台本の区画', () => {
    it('最初は空。文字数を「0 / 20,000 文字」の形で出す。詳細は出さない', async () => {
      const { result } = await renderLoaded();

      expect(result.current.presenter.disabledViewProps).toBeNull();
      expect(form(result).values).toEqual({ title: '', script: '' });
      expect(form(result).scriptLength).toBe('0 / 20,000 文字');
      expect(form(result).errors).toEqual({ title: null, script: null });
      expect(view(result).detail).toBeNull();
      expect(fetchModel3dItem).not.toHaveBeenCalled();
    });

    it('文字数は入力に合わせて変わる', async () => {
      const { result } = await renderLoaded();
      typeScript(result, '', 'a'.repeat(1234));

      expect(form(result).scriptLength).toBe('1,234 / 20,000 文字');
    });

    it('確認の理由は「作る」を押すまで出さず、押したら送らずに出す', async () => {
      const { result } = await renderLoaded();
      typeScript(result, 'a'.repeat(101), '   ');
      expect(form(result).errors).toEqual({ title: null, script: null });

      act(() => form(result).onSubmit());

      expect(form(result).errors).toEqual({
        title: '名前は 100 文字以内で入力してください',
        script: '台本を入力してください',
      });
      expect(createModel3dItem).not.toHaveBeenCalled();
    });

    it('名前の前後の空白を除いて送る。送っている間は押せない。成功したら詳細に移り、一覧を取り直し、入力は残す', async () => {
      let resolve: (item: ReturnType<typeof model3dItem>) => void = () => {};
      vi.mocked(createModel3dItem).mockReturnValue(
        new Promise((r) => {
          resolve = r;
        }),
      );
      const { result, invalidate } = await renderLoaded();
      typeScript(result, '  マグカップ ', MUG_SCRIPT);

      act(() => form(result).onSubmit());
      await waitFor(() => expect(form(result).submitting).toBe(true));
      expect(createModel3dItem).toHaveBeenCalledWith(1, {
        title: 'マグカップ',
        script: MUG_SCRIPT,
      });
      // 送っている間にもう一度押しても送らない
      act(() => form(result).onSubmit());
      expect(createModel3dItem).toHaveBeenCalledTimes(1);

      await act(async () => resolve(model3dItem()));

      await waitFor(() => expect(result.current.location.pathname).toBe('/projects/1/model3d/12'));
      expect(form(result).submitting).toBe(false);
      expect(form(result).values).toEqual({ title: '  マグカップ ', script: MUG_SCRIPT });
      expect(invalidatedKeys(invalidate)).toContainEqual(model3dQueryKeys.items(1));
      // 作った 3D モデルを、取得を待たずに詳細に出す
      expect(detail(result).item?.title).toBe('マグカップ');
    });

    it('400 は台本のエラーとして出し、入力は残す。コピーで API のメッセージを写す', async () => {
      vi.mocked(createModel3dItem).mockRejectedValue(
        new ApiError(400, 'x', { detail: '台本にエラーがあります：line 2: unknown name' }),
      );
      const { result } = await renderLoaded();
      typeScript(result, '', 'box(');

      act(() => form(result).onSubmit());

      await waitFor(() =>
        expect(form(result).scriptError).toBe('台本にエラーがあります：line 2: unknown name'),
      );
      expect(form(result).sendError).toBeNull();
      expect(form(result).values.script).toBe('box(');

      // 台本を直しても、次に「作る」を押すまでエラーは残す
      act(() => form(result).onScriptChange('box()'));
      expect(form(result).scriptError).toBe('台本にエラーがあります：line 2: unknown name');

      act(() => form(result).onCopyScriptError());
      expect(copyText).toHaveBeenCalledWith('台本にエラーがあります：line 2: unknown name');
      await waitFor(() =>
        expect(form(result).notice).toEqual({
          kind: 'info',
          text: 'エラーのメッセージをコピーしました',
        }),
      );
    });

    it('エラーのメッセージを写せなかったら、手でコピーするダイアログを出す。閉じたら消す', async () => {
      vi.mocked(createModel3dItem).mockRejectedValue(
        new ApiError(400, 'x', { detail: '台本にエラーがあります' }),
      );
      vi.mocked(copyText).mockRejectedValue(new ClipboardError());
      const { result } = await renderLoaded();
      typeScript(result, '', 'box(');
      act(() => form(result).onSubmit());
      await waitFor(() => expect(form(result).scriptError).not.toBeNull());

      act(() => form(result).onCopyScriptError());

      await waitFor(() => expect(form(result).manualCopyText).toBe('台本にエラーがあります'));
      expect(form(result).notice).toBeNull();

      act(() => form(result).onManualCopyClose());
      expect(form(result).manualCopyText).toBeNull();
      expect(form(result).notice).toBeNull();
    });

    it('次に「作る」を押したら、前のエラーを消す', async () => {
      vi.mocked(createModel3dItem).mockRejectedValueOnce(
        new ApiError(400, 'x', { detail: '台本にエラーがあります' }),
      );
      const { result } = await renderLoaded();
      typeScript(result, '', 'box(');
      act(() => form(result).onSubmit());
      await waitFor(() => expect(form(result).scriptError).not.toBeNull());

      vi.mocked(createModel3dItem).mockResolvedValue(model3dItem());
      act(() => form(result).onSubmit());

      expect(form(result).scriptError).toBeNull();
      await waitFor(() => expect(result.current.location.pathname).toBe('/projects/1/model3d/12'));
      expect(form(result).scriptError).toBeNull();
    });

    it('403 はプロジェクトの情報を取り直す', async () => {
      vi.mocked(createModel3dItem).mockRejectedValue(new ApiError(403, 'x'));
      const { result, invalidate } = await renderLoaded();
      typeScript(result, '', MUG_SCRIPT);

      act(() => form(result).onSubmit());

      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1)),
      );
      expect(form(result).scriptError).toBeNull();
      expect(form(result).sendError).toBeNull();
    });

    it.each([
      [new ApiError(503, 'x'), '3D モデルを作るサービスに接続できません'],
      [new ApiError(500, 'x'), '3D モデルを作れませんでした（500）'],
      [new TypeError('failed'), '3D モデルを作れませんでした（サーバーに接続できませんでした）'],
    ])('そのほかのエラー（%s）は、文言を出す', async (error, message) => {
      vi.mocked(createModel3dItem).mockRejectedValue(error);
      const { result } = await renderLoaded();
      typeScript(result, '', MUG_SCRIPT);

      act(() => form(result).onSubmit());

      await waitFor(() => expect(form(result).sendError).toBe(message));
      expect(form(result).scriptError).toBeNull();
    });

    it('画面を開いたときに LLM 用の説明を取っておき、押したら待たずにクリップボードに写して、お知らせを出す', async () => {
      const { result } = await renderLoaded();
      await waitFor(() => expect(form(result).copyingGuide).toBe(false));
      expect(fetchModel3dGuide).toHaveBeenCalledWith(1);

      act(() => form(result).onCopyGuide());

      // 押した処理の中で写す（Safari は押した操作の直後でないと写させない）
      expect(copyText).toHaveBeenCalledWith('# Forma の説明');
      await waitFor(() =>
        expect(form(result).notice).toEqual({ kind: 'info', text: 'LLM 用の説明をコピーしました' }),
      );
      // 取り直さない
      expect(fetchModel3dGuide).toHaveBeenCalledTimes(1);
    });

    it('LLM 用の説明を取っている間は、押せない', async () => {
      vi.mocked(fetchModel3dGuide).mockReturnValue(new Promise(() => {}));
      const { result } = await renderLoaded();

      expect(form(result).copyingGuide).toBe(true);
      act(() => form(result).onCopyGuide());
      expect(copyText).not.toHaveBeenCalled();
    });

    it('3D モデルが無効なプロジェクトでは、LLM 用の説明を取らない', () => {
      withProject({ features: { ...PROJECT.features, model3d: false } });
      renderPresenter();

      expect(fetchModel3dGuide).not.toHaveBeenCalled();
    });

    it('前もって取れなかったときは、押すまでエラーを出さず、押したら取り直して写す', async () => {
      vi.mocked(fetchModel3dGuide).mockRejectedValueOnce(new ApiError(503, 'x'));
      const { result } = await renderLoaded();
      await waitFor(() => expect(form(result).copyingGuide).toBe(false));
      expect(form(result).notice).toBeNull();

      act(() => form(result).onCopyGuide());

      await waitFor(() =>
        expect(form(result).notice).toEqual({ kind: 'info', text: 'LLM 用の説明をコピーしました' }),
      );
      expect(fetchModel3dGuide).toHaveBeenCalledTimes(2);
      expect(copyText).toHaveBeenCalledWith('# Forma の説明');
      expect(form(result).copyingGuide).toBe(false);
    });

    it.each([
      [new ApiError(503, 'x'), '3D モデルを作るサービスに接続できません'],
      [new ApiError(500, 'x'), 'LLM 用の説明を取れませんでした（500）'],
      [new TypeError('failed'), 'LLM 用の説明を取れませんでした（サーバーに接続できませんでした）'],
    ])('押して取り直しても取れないとき（%s）は、お知らせでエラーを出す', async (error, message) => {
      vi.mocked(fetchModel3dGuide).mockRejectedValue(error);
      const { result } = await renderLoaded();
      await waitFor(() => expect(form(result).copyingGuide).toBe(false));

      act(() => form(result).onCopyGuide());

      await waitFor(() => expect(form(result).notice).toEqual({ kind: 'error', text: message }));
      expect(copyText).not.toHaveBeenCalled();
    });

    it('押して取り直している間は押せず、もう一度押しても取り直さない', async () => {
      vi.mocked(fetchModel3dGuide)
        .mockRejectedValueOnce(new ApiError(503, 'x'))
        .mockReturnValueOnce(new Promise(() => {}));
      const { result } = await renderLoaded();
      await waitFor(() => expect(form(result).copyingGuide).toBe(false));

      act(() => form(result).onCopyGuide());
      await waitFor(() => expect(form(result).copyingGuide).toBe(true));
      act(() => form(result).onCopyGuide());

      expect(fetchModel3dGuide).toHaveBeenCalledTimes(2);
      expect(copyText).not.toHaveBeenCalled();
    });

    it('押して取り直したときに 403 なら、プロジェクトの情報を取り直す', async () => {
      vi.mocked(fetchModel3dGuide)
        .mockRejectedValueOnce(new ApiError(503, 'x'))
        .mockRejectedValueOnce(new ApiError(403, 'x'));
      const { result, invalidate } = await renderLoaded();
      await waitFor(() => expect(form(result).copyingGuide).toBe(false));
      expect(invalidatedKeys(invalidate)).not.toContainEqual(projectQueryKeys.detail(1));

      act(() => form(result).onCopyGuide());

      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1)),
      );
    });

    it('前もって取るときに 403 なら、プロジェクトの情報を取り直す', async () => {
      vi.mocked(fetchModel3dGuide).mockRejectedValue(new ApiError(403, 'x'));
      const { invalidate } = await renderLoaded();

      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1)),
      );
    });

    it('「作る」を押したら、確認の理由で送らなかったときもお知らせを消す', async () => {
      const { result } = await renderLoaded();
      await waitFor(() => expect(form(result).copyingGuide).toBe(false));
      act(() => form(result).onCopyGuide());
      await waitFor(() => expect(form(result).notice).not.toBeNull());

      act(() => form(result).onSubmit());

      expect(form(result).notice).toBeNull();
      expect(form(result).errors.script).toBe('台本を入力してください');
    });

    it('LLM 用の説明をクリップボードに写せないときは、手でコピーするダイアログを出す', async () => {
      vi.mocked(copyText).mockRejectedValue(new ClipboardError());
      const { result } = await renderLoaded();
      await waitFor(() => expect(form(result).copyingGuide).toBe(false));

      act(() => form(result).onCopyGuide());

      await waitFor(() => expect(form(result).manualCopyText).toBe('# Forma の説明'));
      expect(form(result).notice).toBeNull();
    });
  });

  describe('詳細', () => {
    it('数値・寸法・日時・ファイルのアドレス・ダウンロードのファイル名を出す', async () => {
      const { result } = await renderDetail();

      expect(fetchModel3dItem).toHaveBeenCalledWith(1, 12);
      expect(detail(result).status).toBeNull();
      expect(detail(result).item).toEqual({
        title: 'マグカップ',
        glbUrl: '/api/projects/1/model3d-items/12/glb',
        viewerLabel: 'マグカップの 3D 表示',
        previewUrl: '/api/projects/1/model3d-items/12/preview',
        previewAlt: 'マグカップのプレビュー',
        stats: '11.6 × 8.0 × 10.0 cm / 頂点 410 / 面 820 / 16ms',
        createdAt: expect.stringMatching(/^2026-12-03 \d\d:00$/),
        componentsWarning: null,
        warnings: [],
        downloads: [
          {
            label: 'GLB をダウンロード',
            href: '/api/projects/1/model3d-items/12/glb',
            fileName: 'マグカップ.glb',
          },
          {
            label: 'STL をダウンロード',
            href: '/api/projects/1/model3d-items/12/stl',
            fileName: 'マグカップ.stl',
          },
        ],
        script: MUG_SCRIPT,
      });
    });

    it('名前が空なら「（名前なし）」。部品の数の知らせと Forma の注意を出す', async () => {
      vi.mocked(fetchModel3dItem).mockResolvedValue(
        model3dItem({ title: '', components: 21, warnings: ['thin wall detected'] }),
      );
      const { result } = await renderDetail();

      const item = detail(result).item;
      expect(item?.title).toBe('（名前なし）');
      expect(item?.previewAlt).toBe('（名前なし）のプレビュー');
      expect(item?.componentsWarning).toContain('部品が 21 個に分かれています');
      expect(item?.warnings).toEqual(['thin wall detected']);
      expect(item?.downloads.map((d) => d.fileName)).toEqual(['model3d-12.glb', 'model3d-12.stl']);
    });

    it('404 は「3D モデルが見つかりません」（入力と一覧は使える）', async () => {
      vi.mocked(fetchModel3dItem).mockRejectedValue(
        new ApiError(404, 'x', { detail: '3D モデルが見つかりません' }),
      );
      const { result } = await renderLoaded('/projects/1/model3d/99');

      await waitFor(() =>
        expect(detail(result).status).toEqual({
          kind: 'notFound',
          message: '3D モデルが見つかりません',
        }),
      );
      expect(detail(result).item).toBeNull();
    });

    it('ID の形が正しくないときも「3D モデルが見つかりません」（取得しない）', async () => {
      const { result } = await renderLoaded('/projects/1/model3d/abc');

      expect(detail(result).status).toEqual({
        kind: 'notFound',
        message: '3D モデルが見つかりません',
      });
      expect(fetchModel3dItem).not.toHaveBeenCalled();
    });

    it('そのほかの読み込みのエラーは、文言と再読み込み', async () => {
      vi.mocked(fetchModel3dItem).mockRejectedValueOnce(new ApiError(500, 'x'));
      const { result } = await renderLoaded('/projects/1/model3d/12');

      await waitFor(() =>
        expect(detail(result).status).toEqual({
          kind: 'error',
          message: '3D モデルを読み込めませんでした（500）',
        }),
      );
      act(() => detail(result).onReload());
      await waitFor(() => expect(detail(result).item).not.toBeNull());
    });

    it('名前を変える：入力欄に変わり、保存で PATCH し、詳細と一覧に反映する', async () => {
      vi.mocked(updateModel3dItemTitle).mockResolvedValue(model3dItem({ title: '机' }));
      const { result, invalidate } = await renderDetail();

      act(() => detail(result).onRenameStart());
      expect(detail(result).rename).toEqual({ value: 'マグカップ', error: null, saving: false });

      act(() => detail(result).onRenameChange('机'));
      act(() => detail(result).onRenameSave());

      await waitFor(() => expect(detail(result).rename).toBeNull());
      expect(updateModel3dItemTitle).toHaveBeenCalledWith(1, 12, '机');
      expect(detail(result).item?.title).toBe('机');
      expect(invalidatedKeys(invalidate)).toContainEqual(model3dQueryKeys.items(1));
    });

    it('名前が長すぎるときは送らずにエラーを出す。キャンセルで戻る', async () => {
      const { result } = await renderDetail();
      act(() => detail(result).onRenameStart());
      act(() => detail(result).onRenameChange('a'.repeat(101)));

      act(() => detail(result).onRenameSave());

      expect(detail(result).rename?.error).toBe('名前は 100 文字以内で入力してください');
      expect(updateModel3dItemTitle).not.toHaveBeenCalled();
      act(() => detail(result).onRenameCancel());
      expect(detail(result).rename).toBeNull();
    });

    it('名前を変えられないときは、エラーを出し、入力欄は残す', async () => {
      vi.mocked(updateModel3dItemTitle).mockRejectedValue(new ApiError(500, 'x'));
      const { result } = await renderDetail();
      act(() => detail(result).onRenameStart());

      act(() => detail(result).onRenameSave());

      await waitFor(() => expect(detail(result).message).toBe('保存できませんでした（500）'));
      expect(detail(result).rename).not.toBeNull();
    });

    it('台本を入力欄に写す：入力が空なら確認せずに写し、区画までスクロールする', async () => {
      const { result } = await renderDetail();

      act(() => detail(result).onCopyToForm());

      expect(detail(result).confirm).toBeNull();
      expect(form(result).values).toEqual({ title: 'マグカップ', script: MUG_SCRIPT });
      expect(form(result).scrollRequest).toBe(1);
    });

    it('台本を入力欄に写す：入力中の内容があれば確認し、置き換える・キャンセル', async () => {
      const { result } = await renderDetail();
      typeScript(result, '', 'box()');

      act(() => detail(result).onCopyToForm());
      expect(detail(result).confirm).toMatchObject({
        message: '入力中の台本を置き換えます',
        confirmLabel: '置き換える',
      });
      act(() => detail(result).confirm?.onCancel());
      expect(detail(result).confirm).toBeNull();
      expect(form(result).values.script).toBe('box()');

      act(() => detail(result).onCopyToForm());
      act(() => detail(result).confirm?.onConfirm());

      expect(detail(result).confirm).toBeNull();
      expect(form(result).values).toEqual({ title: 'マグカップ', script: MUG_SCRIPT });
    });

    it('削除：確認のあと DELETE し、詳細を閉じて一覧を取り直す', async () => {
      vi.mocked(deleteModel3dItem).mockResolvedValue(undefined);
      const { result, invalidate } = await renderDetail();

      act(() => detail(result).onDelete());
      expect(detail(result).confirm).toMatchObject({
        message: 'この 3D モデルを削除します',
        confirmLabel: '削除する',
        danger: true,
      });
      act(() => detail(result).confirm?.onConfirm());

      await waitFor(() => expect(result.current.location.pathname).toBe('/projects/1/model3d'));
      expect(deleteModel3dItem).toHaveBeenCalledWith(1, 12);
      expect(view(result).detail).toBeNull();
      expect(invalidatedKeys(invalidate)).toContainEqual(model3dQueryKeys.items(1));
    });

    it('削除できないときは、エラーを出して詳細に残る', async () => {
      vi.mocked(deleteModel3dItem).mockRejectedValue(
        new ApiError(404, 'x', { detail: '3D モデルが見つかりません' }),
      );
      const { result } = await renderDetail();

      act(() => detail(result).onDelete());
      act(() => detail(result).confirm?.onConfirm());

      await waitFor(() => expect(detail(result).message).toBe('3D モデルが見つかりません'));
      expect(detail(result).confirm).toBeNull();
      expect(result.current.location.pathname).toBe('/projects/1/model3d/12');
    });

    it('別の 3D モデルを開いたら、名前の変更の入力を捨てる', async () => {
      const { result } = await renderDetail();
      act(() => detail(result).onRenameStart());

      vi.mocked(fetchModel3dItem).mockResolvedValue(model3dItem({ id: 13, title: '机' }));
      act(() => void result.current.navigate('/projects/1/model3d/13'));

      await waitFor(() => expect(detail(result).item?.title).toBe('机'));
      expect(detail(result).rename).toBeNull();
    });

    it('読み込みが 403 なら、プロジェクトの情報を取り直す', async () => {
      vi.mocked(fetchModel3dItem).mockRejectedValue(new ApiError(403, 'x'));
      const { invalidate } = renderPresenter('/projects/1/model3d/12');

      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1)),
      );
    });
  });

  describe('一覧', () => {
    it('新しい順のまま、カードにする（名前・日時・プレビュー・移る先・開いている印・警告の印）', async () => {
      vi.mocked(fetchModel3dItems).mockResolvedValue([
        model3dSummary({ id: 13, title: '', components: 3 }),
        model3dSummary({ id: 12 }),
      ]);
      const { result } = await renderLoaded('/projects/1/model3d/12');

      expect(view(result).list.items).toEqual([
        {
          id: 13,
          title: '（名前なし）',
          createdAt: expect.stringMatching(/^2026-12-03 /),
          previewUrl: '/api/projects/1/model3d-items/13/preview',
          to: '/projects/1/model3d/13',
          selected: false,
          hasWarning: true,
        },
        {
          id: 12,
          title: 'マグカップ',
          createdAt: expect.stringMatching(/^2026-12-03 /),
          previewUrl: '/api/projects/1/model3d-items/12/preview',
          to: '/projects/1/model3d/12',
          selected: true,
          hasWarning: false,
        },
      ]);
    });

    it('ないときの文言', async () => {
      const { result } = await renderLoaded();

      expect(view(result).list.items).toEqual([]);
      expect(view(result).list.emptyMessage).toBe('まだ 3D モデルを作っていません');
    });

    it('読み込めないときは、文言と再読み込み', async () => {
      vi.mocked(fetchModel3dItems).mockRejectedValueOnce(new ApiError(500, 'x'));
      const { result } = renderPresenter();

      await waitFor(() =>
        expect(view(result).list.status).toEqual({
          kind: 'error',
          message: '3D モデルの一覧を読み込めませんでした（500）',
        }),
      );
      act(() => view(result).list.onReload());
      await waitFor(() => expect(view(result).list.status).toBeNull());
    });

    it('読み込みが 403 なら、プロジェクトの情報を取り直す', async () => {
      vi.mocked(fetchModel3dItems).mockRejectedValue(new ApiError(403, 'x'));
      const { invalidate } = renderPresenter();

      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1)),
      );
    });
  });
});
