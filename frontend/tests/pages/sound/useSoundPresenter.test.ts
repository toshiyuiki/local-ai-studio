import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useProjectOutletContext } from '../../../src/layouts/ProjectLayout/projectOutletContext';
import { useSoundPresenter } from '../../../src/pages/sound/useSoundPresenter';
import { projectQueryKeys } from '../../../src/services/projects/queryKeys';
import type { ProjectResponse } from '../../../src/services/projects/types';
import { soundQueryKeys } from '../../../src/services/sound/queryKeys';
import {
  cancelSoundGeneration,
  createSoundGeneration,
  deleteSoundGeneration,
  fetchSoundGenerations,
} from '../../../src/services/sound/soundApi';
import {
  queuedSoundGeneration,
  runningSoundGeneration,
  soundGeneration,
} from '../../helpers/soundFixtures';
import { createTestQueryClient, createWrapper } from '../../helpers/queryClient';

vi.mock('../../../src/layouts/ProjectLayout/projectOutletContext', () => ({
  useProjectOutletContext: vi.fn(),
}));
vi.mock('../../../src/services/sound/soundApi', () => ({
  fetchSoundGenerations: vi.fn(),
  createSoundGeneration: vi.fn(),
  cancelSoundGeneration: vi.fn(),
  deleteSoundGeneration: vi.fn(),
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
    model3d: false,
    sound: true,
    voice: false,
  },
  llm_models: [],
  knowledge_bases: [],
  image_models: [],
  loras: [],
  image_libraries: [],
};

/** ProjectLayout が渡すプロジェクトを決める */
function withProject(overrides: Partial<ProjectResponse> = {}) {
  vi.mocked(useProjectOutletContext).mockReturnValue({ project: { ...PROJECT, ...overrides } });
}

function renderPresenter() {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const hook = renderHook(() => useSoundPresenter(), {
    wrapper: createWrapper({}, queryClient),
  });
  return { ...hook, invalidate };
}

type Result = ReturnType<typeof renderPresenter>['result'];

/** 一覧を読み込むまで待つ */
async function renderLoaded() {
  const rendered = renderPresenter();
  await waitFor(() => expect(rendered.result.current.viewProps.list.status).toBeNull());
  return rendered;
}

function form(result: Result) {
  return result.current.viewProps.form;
}

/** 説明を入れて「生成する」を押す */
function typeAndSubmit(result: Result, prompt = 'footsteps walking on gravel') {
  act(() => form(result).onFieldChange('prompt', prompt));
  act(() => form(result).onSubmit());
}

function invalidatedKeys(invalidate: ReturnType<typeof renderPresenter>['invalidate']) {
  return invalidate.mock.calls.map(([filters]) => filters?.queryKey);
}

describe('useSoundPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchSoundGenerations).mockResolvedValue([]);
    withProject();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('効果音が無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を出し、一覧を取得しない', () => {
    withProject({ features: { ...PROJECT.features, sound: false } });
    const { result } = renderPresenter();

    expect(result.current.disabledViewProps).toEqual({
      title: '効果音',
      message: 'この機能はこのプロジェクトでは使えません',
    });
    expect(fetchSoundGenerations).not.toHaveBeenCalled();
  });

  it('見出しと、ライセンスの説明（本文へのリンク）を渡す', async () => {
    const { result } = await renderLoaded();

    expect(result.current.disabledViewProps).toBeNull();
    expect(result.current.viewProps.title).toBe('効果音');
    expect(result.current.viewProps.license).toMatchObject({
      credit: '効果音は Stable Audio Open 1.0 で作っています。Powered by Stability AI',
      licenseLinkText: 'Stability AI Community License',
      licenseUrl: 'https://huggingface.co/Comfy-Org/stable-audio-open-1.0/blob/main/LICENSE.md',
    });
  });

  describe('入力', () => {
    it('最初の値と選択肢・目安', async () => {
      const { result } = await renderLoaded();

      expect(form(result).values).toEqual({
        prompt: '',
        negativePrompt: '',
        seconds: '0.5',
        steps: '25',
        seed: '',
      });
      expect(form(result).secondsRange).toEqual({ min: 0.1, max: 10, step: 0.1 });
      expect(form(result).stepsRange).toEqual({ min: 10, max: 50, step: 1 });
      expect(form(result).hint).toBe(
        '目安：1 秒以下で約 70 秒、3 秒で約 80 秒、10 秒で約 2 分半（ステップ 25。ほかの生成を待つ時間は含みません）',
      );
      expect(form(result).examples).toHaveLength(6);
    });

    it('例を押すと、今の入力を置き換える', async () => {
      const { result } = await renderLoaded();
      act(() => form(result).onFieldChange('prompt', 'something else'));

      act(() => form(result).onExampleSelect('heavy rain falling on a tin roof'));

      expect(form(result).values.prompt).toBe('heavy rain falling on a tin roof');
    });

    it('日本語の文字があるときは、その欄に注意を出す（送るのは止めない）', async () => {
      vi.mocked(createSoundGeneration).mockResolvedValue(queuedSoundGeneration());
      const { result } = await renderLoaded();
      expect(form(result).warnings).toEqual({ prompt: null, negativePrompt: null });

      act(() => form(result).onFieldChange('negativePrompt', '音楽'));
      expect(form(result).warnings).toEqual({
        prompt: null,
        negativePrompt: '日本語はほとんど読めません。英語で書いてください',
      });

      typeAndSubmit(result, '木のドアをノック');
      expect(form(result).warnings.prompt).toBe('日本語はほとんど読めません。英語で書いてください');
      await waitFor(() => expect(createSoundGeneration).toHaveBeenCalledTimes(1));
    });

    it('「生成する」を押すまでは確認の理由を出さず、押したら出して送らない', async () => {
      const { result } = await renderLoaded();
      act(() => form(result).onFieldChange('steps', '5'));
      act(() => form(result).onFieldChange('seconds', '0.05'));
      expect(form(result).errors.steps).toBeNull();

      act(() => form(result).onSubmit());

      expect(form(result).errors).toEqual({
        prompt: '作りたい音を入力してください',
        negativePrompt: null,
        seconds: '長さは 0.1〜10.0 の数で入力してください（0.1 秒刻み）',
        steps: 'ステップは 10〜50 の整数で入力してください',
        seed: null,
      });
      expect(createSoundGeneration).not.toHaveBeenCalled();
    });

    it('本文を送り（シードが空なら null）、一覧を取り直す。入力は残す', async () => {
      vi.mocked(createSoundGeneration).mockResolvedValue(queuedSoundGeneration());
      const { result, invalidate } = await renderLoaded();
      act(() => form(result).onFieldChange('seconds', '2.5'));

      typeAndSubmit(result);

      await waitFor(() =>
        expect(createSoundGeneration).toHaveBeenCalledWith(1, {
          prompt: 'footsteps walking on gravel',
          negative_prompt: '',
          seconds: 2.5,
          steps: 25,
          seed: null,
        }),
      );
      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(soundQueryKeys.generations(1)),
      );
      expect(form(result).values.prompt).toBe('footsteps walking on gravel');
    });

    it('送っている間は「生成する」を押せず、2 回目は送らない', async () => {
      let resolve: () => void = () => {};
      vi.mocked(createSoundGeneration).mockReturnValue(
        new Promise((r) => {
          resolve = () => r(queuedSoundGeneration());
        }),
      );
      const { result } = await renderLoaded();

      typeAndSubmit(result);
      await waitFor(() => expect(form(result).submitting).toBe(true));
      act(() => form(result).onSubmit());
      expect(createSoundGeneration).toHaveBeenCalledTimes(1);

      await act(async () => resolve());
      await waitFor(() => expect(form(result).submitting).toBe(false));
    });

    it('403：プロジェクトの情報を取り直す', async () => {
      vi.mocked(createSoundGeneration).mockRejectedValue(
        new ApiError(403, 'x', { detail: 'この機能はこのプロジェクトでは使えません' }),
      );
      const { result, invalidate } = await renderLoaded();

      typeAndSubmit(result);

      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1)),
      );
    });

    it('409：API のメッセージを出す（プロジェクトは取り直さない）', async () => {
      vi.mocked(createSoundGeneration).mockRejectedValue(
        new ApiError(409, 'x', { detail: '生成の待ちは 3 件までです。終わるまで待ってください' }),
      );
      const { result, invalidate } = await renderLoaded();

      typeAndSubmit(result);

      await waitFor(() =>
        expect(form(result).sendError).toBe('生成の待ちは 3 件までです。終わるまで待ってください'),
      );
      expect(invalidatedKeys(invalidate)).not.toContainEqual(projectQueryKeys.detail(1));
    });

    it('サーバーに届かないとき', async () => {
      vi.mocked(createSoundGeneration).mockRejectedValue(new TypeError('Failed to fetch'));
      const { result } = await renderLoaded();

      typeAndSubmit(result);

      await waitFor(() =>
        expect(form(result).sendError).toBe(
          '生成を始められませんでした（サーバーに接続できませんでした）',
        ),
      );
    });
  });

  describe('一覧', () => {
    it('生成を一覧の1件にして渡す（完了した生成は音のアドレス）', async () => {
      vi.mocked(fetchSoundGenerations).mockResolvedValue([
        queuedSoundGeneration({ id: 8, queue_position: 1 }),
        soundGeneration(),
      ]);
      const { result } = await renderLoaded();

      const items = result.current.viewProps.list.items;
      expect(items.map((item) => [item.id, item.statusText])).toEqual([
        [8, '待ち（前に1件）'],
        [7, '完了'],
      ]);
      expect(items[1].audio).toEqual({
        src: '/api/projects/1/sound-generations/7/audio',
        fileName: 'sound-7.flac',
      });
      expect(result.current.viewProps.list.emptyMessage).toBe('まだ効果音を生成していません');
    });

    it('待ち・生成中の生成がある間は 2 秒ごとに取り直し、すべて終わったら止める', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.mocked(fetchSoundGenerations)
        .mockResolvedValueOnce([queuedSoundGeneration()])
        .mockResolvedValueOnce([runningSoundGeneration()])
        .mockResolvedValue([soundGeneration()]);
      const { result } = await renderLoaded();
      expect(result.current.viewProps.list.items[0].status).toBe('queued');

      await act(() => vi.advanceTimersByTimeAsync(2000));
      await waitFor(() => expect(result.current.viewProps.list.items[0].status).toBe('running'));
      await act(() => vi.advanceTimersByTimeAsync(2000));
      await waitFor(() => expect(result.current.viewProps.list.items[0].status).toBe('completed'));
      expect(fetchSoundGenerations).toHaveBeenCalledTimes(3);

      await act(() => vi.advanceTimersByTimeAsync(6000));
      expect(fetchSoundGenerations).toHaveBeenCalledTimes(3);
    });

    it('読み込みのエラーは「読み込めませんでした」と再読み込み', async () => {
      vi.mocked(fetchSoundGenerations).mockRejectedValueOnce(new ApiError(500, 'x'));
      const { result } = renderPresenter();

      await waitFor(() =>
        expect(result.current.viewProps.list.status).toEqual({
          kind: 'error',
          message: '生成の一覧を読み込めませんでした（500）',
        }),
      );

      vi.mocked(fetchSoundGenerations).mockResolvedValue([soundGeneration()]);
      act(() => result.current.viewProps.list.onReload());
      await waitFor(() => expect(result.current.viewProps.list.items).toHaveLength(1));
    });

    it('読み込みが 403 なら、プロジェクトの情報を取り直す', async () => {
      vi.mocked(fetchSoundGenerations).mockRejectedValue(new ApiError(403, 'x'));
      const { invalidate } = renderPresenter();

      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1)),
      );
    });
  });

  it('同じ設定で入力：設定（シードも）を写し、入力欄までスクロールする合図を出す', async () => {
    vi.mocked(fetchSoundGenerations).mockResolvedValue([
      soundGeneration({ prompt: 'rain', negative_prompt: 'music', seconds: 7, steps: 40, seed: 9 }),
    ]);
    const { result } = await renderLoaded();
    expect(form(result).scrollRequest).toBe(0);

    act(() => result.current.viewProps.list.onReuse(7));

    expect(form(result).values).toEqual({
      prompt: 'rain',
      negativePrompt: 'music',
      seconds: '7.0',
      steps: '40',
      seed: '9',
    });
    expect(form(result).scrollRequest).toBe(1);
  });

  it('ほかのプロジェクトへ移ったら、入力・メッセージ・削除の確認を捨て、移った先の一覧を取得する', async () => {
    vi.mocked(fetchSoundGenerations).mockResolvedValue([soundGeneration()]);
    vi.mocked(createSoundGeneration).mockRejectedValue(
      new ApiError(409, 'x', { detail: '生成の待ちは 3 件までです。終わるまで待ってください' }),
    );
    const { result, rerender } = await renderLoaded();
    typeAndSubmit(result, 'rain');
    await waitFor(() => expect(form(result).sendError).not.toBeNull());
    act(() => result.current.viewProps.list.onDelete(7));
    expect(result.current.viewProps.list.confirm).not.toBeNull();

    withProject({ id: 2 });
    rerender();

    expect(form(result).values.prompt).toBe('');
    expect(form(result).sendError).toBeNull();
    expect(form(result).errors.prompt).toBeNull();
    expect(result.current.viewProps.list.confirm).toBeNull();
    await waitFor(() => expect(fetchSoundGenerations).toHaveBeenCalledWith(2));
  });

  describe('取り消し・削除', () => {
    it('取り消しは確認を出さずに送り、一覧を取り直す', async () => {
      vi.mocked(fetchSoundGenerations).mockResolvedValue([runningSoundGeneration()]);
      vi.mocked(cancelSoundGeneration).mockResolvedValue(soundGeneration({ status: 'canceled' }));
      const { result, invalidate } = await renderLoaded();

      act(() => result.current.viewProps.list.onCancel(7));

      await waitFor(() => expect(cancelSoundGeneration).toHaveBeenCalledWith(1, 7));
      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(soundQueryKeys.generations(1)),
      );
      expect(result.current.viewProps.list.confirm).toBeNull();
    });

    it('取り消しが 409 なら、一覧の上に API のメッセージを出す', async () => {
      vi.mocked(fetchSoundGenerations).mockResolvedValue([runningSoundGeneration()]);
      vi.mocked(cancelSoundGeneration).mockRejectedValue(
        new ApiError(409, 'x', { detail: '待ち・生成中の生成だけ取り消せます' }),
      );
      const { result } = await renderLoaded();

      act(() => result.current.viewProps.list.onCancel(7));

      await waitFor(() =>
        expect(result.current.viewProps.list.message).toBe('待ち・生成中の生成だけ取り消せます'),
      );
    });

    it('削除は確認のダイアログを出し、削除して一覧を取り直す', async () => {
      vi.mocked(fetchSoundGenerations).mockResolvedValue([soundGeneration()]);
      vi.mocked(deleteSoundGeneration).mockResolvedValue();
      const { result, invalidate } = await renderLoaded();

      act(() => result.current.viewProps.list.onDelete(7));
      expect(result.current.viewProps.list.confirm).toMatchObject({
        title: '生成を削除する',
        message: 'この生成を削除します。音も聞けなくなります',
        confirmLabel: '削除する',
      });
      expect(deleteSoundGeneration).not.toHaveBeenCalled();

      act(() => result.current.viewProps.list.confirm?.onConfirm());

      await waitFor(() => expect(deleteSoundGeneration).toHaveBeenCalledWith(1, 7));
      await waitFor(() => expect(result.current.viewProps.list.confirm).toBeNull());
      expect(invalidatedKeys(invalidate)).toContainEqual(soundQueryKeys.generations(1));
    });

    it('削除の確認でキャンセルすると削除しない', async () => {
      vi.mocked(fetchSoundGenerations).mockResolvedValue([soundGeneration()]);
      const { result } = await renderLoaded();

      act(() => result.current.viewProps.list.onDelete(7));
      act(() => result.current.viewProps.list.confirm?.onCancel());

      expect(result.current.viewProps.list.confirm).toBeNull();
      expect(deleteSoundGeneration).not.toHaveBeenCalled();
    });

    it('削除が 409 なら API のメッセージを出す', async () => {
      vi.mocked(fetchSoundGenerations).mockResolvedValue([soundGeneration()]);
      vi.mocked(deleteSoundGeneration).mockRejectedValue(
        new ApiError(409, 'x', {
          detail: '生成中は削除できません。取り消してから削除してください',
        }),
      );
      const { result } = await renderLoaded();

      act(() => result.current.viewProps.list.onDelete(7));
      act(() => result.current.viewProps.list.confirm?.onConfirm());

      await waitFor(() =>
        expect(result.current.viewProps.list.message).toBe(
          '生成中は削除できません。取り消してから削除してください',
        ),
      );
    });
  });
});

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

// 送っている途中に、ほかのプロジェクトへ切り替えたときの動き（19_screen_sound.md の「3.」。画像生成と同じ）。
// 画面は作り直されないため、前のプロジェクトの送信の結果を、移った先の画面に出さない。取り直しは送ったプロジェクトで行う
describe('useSoundPresenter（送っている途中の切り替え）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchSoundGenerations).mockResolvedValue([]);
    withProject();
  });

  /** プロジェクト 2 へ切り替え、一覧を読み込むまで待つ */
  async function switchToProject2(rendered: Awaited<ReturnType<typeof renderLoaded>>) {
    withProject({ id: 2 });
    rendered.rerender();
    await waitFor(() => expect(fetchSoundGenerations).toHaveBeenCalledWith(2));
    await waitFor(() => expect(rendered.result.current.viewProps.list.status).toBeNull());
  }

  it('生成の送信の途中に切り替えたら、移った先では押せる。成功したら送ったプロジェクトの一覧を取り直す', async () => {
    const create = deferred<ReturnType<typeof queuedSoundGeneration>>();
    vi.mocked(createSoundGeneration).mockReturnValue(create.promise);
    const rendered = await renderLoaded();
    const { result, invalidate } = rendered;
    typeAndSubmit(result);
    await waitFor(() => expect(form(result).submitting).toBe(true));

    await switchToProject2(rendered);
    expect(form(result).submitting).toBe(false);

    await act(async () => create.resolve(queuedSoundGeneration()));

    expect(invalidatedKeys(invalidate)).toContainEqual(soundQueryKeys.generations(1));
    expect(invalidatedKeys(invalidate)).not.toContainEqual(soundQueryKeys.generations(2));
    expect(form(result).submitting).toBe(false);
  });

  it('生成の送信の途中に切り替えたら、失敗しても移った先にエラーを出さない（403 は送ったプロジェクトの情報を取り直す）', async () => {
    const create = deferred<ReturnType<typeof queuedSoundGeneration>>();
    vi.mocked(createSoundGeneration).mockReturnValue(create.promise);
    const rendered = await renderLoaded();
    const { result, invalidate } = rendered;
    typeAndSubmit(result);
    await waitFor(() => expect(form(result).submitting).toBe(true));
    await switchToProject2(rendered);

    await act(async () =>
      create.reject(new ApiError(403, 'x', { detail: 'この機能はこのプロジェクトでは使えません' })),
    );

    expect(form(result).sendError).toBeNull();
    expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1));
    expect(invalidatedKeys(invalidate)).not.toContainEqual(projectQueryKeys.detail(2));
  });

  it('取り消しの途中に切り替えたら、移った先のボタンを押せなくしない。失敗しても移った先にエラーを出さない', async () => {
    vi.mocked(fetchSoundGenerations).mockResolvedValue([runningSoundGeneration()]);
    const cancel = deferred<ReturnType<typeof soundGeneration>>();
    vi.mocked(cancelSoundGeneration).mockReturnValue(cancel.promise);
    const rendered = await renderLoaded();
    const { result, invalidate } = rendered;
    act(() => result.current.viewProps.list.onCancel(7));
    await waitFor(() => expect(result.current.viewProps.list.busyId).toBe(7));

    await switchToProject2(rendered);
    expect(result.current.viewProps.list.busyId).toBeNull();

    await act(async () =>
      cancel.reject(new ApiError(409, 'x', { detail: '待ち・生成中の生成だけ取り消せます' })),
    );

    expect(result.current.viewProps.list.message).toBeNull();
    expect(invalidatedKeys(invalidate)).toContainEqual(soundQueryKeys.generations(1));
    expect(invalidatedKeys(invalidate)).not.toContainEqual(soundQueryKeys.generations(2));
  });

  it('削除の途中に切り替えたら、移った先の画面を動かさない。送ったプロジェクトの一覧を取り直す', async () => {
    vi.mocked(fetchSoundGenerations).mockResolvedValue([soundGeneration()]);
    const remove = deferred<void>();
    vi.mocked(deleteSoundGeneration).mockReturnValue(remove.promise);
    const rendered = await renderLoaded();
    const { result, invalidate } = rendered;
    act(() => result.current.viewProps.list.onDelete(7));
    act(() => result.current.viewProps.list.confirm?.onConfirm());
    await waitFor(() => expect(result.current.viewProps.list.busyId).toBe(7));

    await switchToProject2(rendered);
    expect(result.current.viewProps.list.busyId).toBeNull();
    expect(result.current.viewProps.list.confirm).toBeNull();

    // 移った先で削除の確認を開いても、前の送信の終わりで閉じない
    act(() => result.current.viewProps.list.onDelete(7));
    expect(result.current.viewProps.list.confirm?.busy).toBe(false);
    await act(async () =>
      remove.reject(
        new ApiError(409, 'x', {
          detail: '生成中は削除できません。取り消してから削除してください',
        }),
      ),
    );

    expect(result.current.viewProps.list.confirm).not.toBeNull();
    expect(result.current.viewProps.list.message).toBeNull();
    expect(invalidatedKeys(invalidate)).toContainEqual(soundQueryKeys.generations(1));
    expect(invalidatedKeys(invalidate)).not.toContainEqual(soundQueryKeys.generations(2));
  });
});
