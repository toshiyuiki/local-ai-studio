import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useProjectOutletContext } from '../../../src/layouts/ProjectLayout/projectOutletContext';
import {
  NO_IMAGE_MODEL_MESSAGE,
  UNAVAILABLE_SETTINGS_NOTICE,
} from '../../../src/pages/images/imageGenerationForm';
import { useImagesPresenter } from '../../../src/pages/images/useImagesPresenter';
import {
  cancelImageGeneration,
  createImageGeneration,
  deleteImageGeneration,
  fetchImageGenerations,
} from '../../../src/services/images/imagesApi';
import { imageQueryKeys } from '../../../src/services/images/queryKeys';
import { projectQueryKeys } from '../../../src/services/projects/queryKeys';
import type { ProjectResponse } from '../../../src/services/projects/types';
import {
  LORA_LCM,
  LORA_STYLE,
  MODEL_V15,
  MODEL_XL,
  imageGeneration,
  queuedGeneration,
  runningGeneration,
} from '../../helpers/imageFixtures';
import { createTestQueryClient, createWrapper } from '../../helpers/queryClient';

vi.mock('../../../src/layouts/ProjectLayout/projectOutletContext', () => ({
  useProjectOutletContext: vi.fn(),
}));
vi.mock('../../../src/services/images/imagesApi', () => ({
  fetchImageGenerations: vi.fn(),
  createImageGeneration: vi.fn(),
  cancelImageGeneration: vi.fn(),
  deleteImageGeneration: vi.fn(),
}));

const PROJECT: ProjectResponse = {
  id: 1,
  name: 'Aプロジェクト',
  description: '',
  features: {
    chat: false,
    image: true,
    rag: false,
    image_search: false,
    model3d: false,
    sound: false,
    voice: false,
  },
  llm_models: [],
  knowledge_bases: [],
  image_models: [MODEL_V15, MODEL_XL],
  loras: [LORA_LCM, LORA_STYLE, 'c.safetensors', 'd.safetensors'],
  image_libraries: [],
};

/** ProjectLayout が渡すプロジェクトを決める */
function withProject(overrides: Partial<ProjectResponse> = {}) {
  vi.mocked(useProjectOutletContext).mockReturnValue({ project: { ...PROJECT, ...overrides } });
}

function renderPresenter() {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const hook = renderHook(() => useImagesPresenter(), {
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
  const value = result.current.viewProps.form;
  if (!value) throw new Error('入力欄がありません');
  return value;
}

/** プロンプトを入れて「生成する」を押す */
function typeAndSubmit(result: Result, prompt = 'a cat') {
  act(() => form(result).onFieldChange('prompt', prompt));
  act(() => form(result).onSubmit());
}

function invalidatedKeys(invalidate: ReturnType<typeof renderPresenter>['invalidate']) {
  return invalidate.mock.calls.map(([filters]) => filters?.queryKey);
}

describe('useImagesPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchImageGenerations).mockResolvedValue([]);
    withProject();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('画像生成が無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を出し、一覧を取得しない', () => {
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
      title: '画像生成',
      message: 'この機能はこのプロジェクトでは使えません',
    });
    expect(fetchImageGenerations).not.toHaveBeenCalled();
  });

  describe('入力', () => {
    it('最初の値（モデルは image_models の先頭）と選択肢', async () => {
      const { result } = await renderLoaded();

      expect(result.current.disabledViewProps).toBeNull();
      expect(form(result).values).toEqual({
        prompt: '',
        negativePrompt: '',
        model: MODEL_V15,
        size: '512x512',
        sampler: 'lcm',
        steps: '4',
        cfg: '1.5',
        seed: '',
        batchSize: '1',
      });
      expect(form(result).modelOptions).toEqual([MODEL_V15, MODEL_XL]);
      expect(form(result).loras).toEqual([]);
      expect(form(result).showAddLora).toBe(true);
      expect(form(result).canAddLora).toBe(true);
    });

    it('使えるモデルがないときは入力欄を出さず、文言を出す（一覧は取得する）', async () => {
      withProject({ image_models: [] });
      const { result } = await renderLoaded();

      expect(result.current.viewProps.form).toBeNull();
      expect(result.current.viewProps.formUnavailableMessage).toBe(NO_IMAGE_MODEL_MESSAGE);
      expect(fetchImageGenerations).toHaveBeenCalledWith(1);
    });

    it('使える LoRA がないときは「LoRA を追加」を出さない', async () => {
      withProject({ loras: [] });
      const { result } = await renderLoaded();
      expect(form(result).showAddLora).toBe(false);
    });

    it('LoRA の行を追加（まだ選んでいない LoRA・強さ 1.0）・外す。3 行まで', async () => {
      const { result } = await renderLoaded();

      act(() => form(result).onLoraAdd());
      act(() => form(result).onLoraAdd());
      expect(form(result).loras.map((row) => [row.name, row.strength])).toEqual([
        [LORA_LCM, '1.0'],
        [LORA_STYLE, '1.0'],
      ]);
      act(() => form(result).onLoraAdd());
      expect(form(result).loras).toHaveLength(3);
      expect(form(result).canAddLora).toBe(false);
      act(() => form(result).onLoraAdd());
      expect(form(result).loras).toHaveLength(3);

      const second = form(result).loras[1].id;
      act(() => form(result).onLoraRemove(second));
      expect(form(result).loras.map((row) => row.name)).toEqual([LORA_LCM, 'c.safetensors']);
      expect(form(result).canAddLora).toBe(true);

      const first = form(result).loras[0].id;
      act(() => form(result).onLoraNameChange(first, LORA_STYLE));
      act(() => form(result).onLoraStrengthChange(first, '0.5'));
      expect(form(result).loras[0]).toMatchObject({ name: LORA_STYLE, strength: '0.5' });
    });

    it('確認に通らないときは、押したあとに理由を出し、送らない', async () => {
      const { result } = await renderLoaded();
      expect(form(result).errors.prompt).toBeNull();

      act(() => form(result).onFieldChange('steps', '31'));
      act(() => form(result).onSubmit());

      expect(form(result).errors.prompt).toBe('プロンプトを入力してください');
      expect(form(result).errors.steps).toBe('ステップは 1〜30 の整数で入力してください');
      expect(createImageGeneration).not.toHaveBeenCalled();

      // 直すと理由が消える
      act(() => form(result).onFieldChange('steps', '4'));
      expect(form(result).errors.steps).toBeNull();
    });

    it('LoRA の行の選択肢から、ほかの行で選んでいる LoRA を外す', async () => {
      const { result } = await renderLoaded();
      act(() => form(result).onLoraAdd());
      act(() => form(result).onLoraAdd());

      const [first, second] = form(result).loras;
      expect(first.options).not.toContain(second.name);
      expect(first.options).toContain(first.name);
      expect(second.options).not.toContain(first.name);
      expect(second.options).toContain(second.name);
    });

    it('同じ LoRA を2回選ぶと、その行に理由を出す', async () => {
      const { result } = await renderLoaded();
      act(() => form(result).onLoraAdd());
      act(() => form(result).onLoraAdd());
      act(() => form(result).onLoraNameChange(form(result).loras[1].id, LORA_LCM));
      typeAndSubmit(result);

      expect(form(result).loras[1].nameError).toBe('同じ LoRA を2回選ぶことはできません');
      expect(createImageGeneration).not.toHaveBeenCalled();
    });

    it('プロジェクトの情報を取り直して選択肢から消えた LoRA の行を外し、消えたモデルは先頭に戻す', async () => {
      const { result, rerender } = await renderLoaded();
      act(() => form(result).onFieldChange('model', MODEL_XL));
      act(() => form(result).onLoraAdd());
      act(() => form(result).onLoraAdd());
      expect(form(result).values.model).toBe(MODEL_XL);

      withProject({ image_models: [MODEL_V15], loras: [LORA_STYLE] });
      rerender();

      expect(form(result).values.model).toBe(MODEL_V15);
      expect(form(result).loras.map((row) => row.name)).toEqual([LORA_STYLE]);
    });
  });

  describe('送信', () => {
    it('本文を送り（シードが空なら null）、一覧を取り直す。入力は残す', async () => {
      vi.mocked(createImageGeneration).mockResolvedValue(queuedGeneration());
      const { result, invalidate } = await renderLoaded();
      act(() => form(result).onLoraAdd());

      typeAndSubmit(result);

      await waitFor(() => expect(createImageGeneration).toHaveBeenCalledTimes(1));
      expect(createImageGeneration).toHaveBeenCalledWith(1, {
        prompt: 'a cat',
        negative_prompt: '',
        model: MODEL_V15,
        loras: [{ name: LORA_LCM, strength: 1 }],
        width: 512,
        height: 512,
        sampler: 'lcm',
        steps: 4,
        cfg: 1.5,
        seed: null,
        batch_size: 1,
      });
      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(imageQueryKeys.generations(1)),
      );
      expect(form(result).values.prompt).toBe('a cat');
      expect(form(result).sendError).toBeNull();
    });

    it('送っている間は submitting になり、もう一度押しても送らない', async () => {
      let resolve: (value: ReturnType<typeof queuedGeneration>) => void = () => {};
      vi.mocked(createImageGeneration).mockImplementation(() => new Promise((r) => (resolve = r)));
      const { result } = await renderLoaded();

      typeAndSubmit(result);
      await waitFor(() => expect(form(result).submitting).toBe(true));
      act(() => form(result).onSubmit());
      expect(createImageGeneration).toHaveBeenCalledTimes(1);

      await act(async () => resolve(queuedGeneration()));
      await waitFor(() => expect(form(result).submitting).toBe(false));
    });

    it('400：API のメッセージを出し、プロジェクトの情報を取り直す', async () => {
      vi.mocked(createImageGeneration).mockRejectedValue(
        new ApiError(400, 'x', { detail: 'この LoRA はこのプロジェクトでは使えません：x' }),
      );
      const { result, invalidate } = await renderLoaded();

      typeAndSubmit(result);

      await waitFor(() =>
        expect(form(result).sendError).toBe('この LoRA はこのプロジェクトでは使えません：x'),
      );
      expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1));
    });

    it('403：プロジェクトの情報を取り直す', async () => {
      vi.mocked(createImageGeneration).mockRejectedValue(
        new ApiError(403, 'x', { detail: 'この機能はこのプロジェクトでは使えません' }),
      );
      const { result, invalidate } = await renderLoaded();

      typeAndSubmit(result);

      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1)),
      );
    });

    it('409：API のメッセージを出す（プロジェクトは取り直さない）', async () => {
      vi.mocked(createImageGeneration).mockRejectedValue(
        new ApiError(409, 'x', { detail: '生成の待ちは 3 件までです。終わるまで待ってください' }),
      );
      const { result, invalidate } = await renderLoaded();

      typeAndSubmit(result);

      await waitFor(() =>
        expect(form(result).sendError).toBe('生成の待ちは 3 件までです。終わるまで待ってください'),
      );
      expect(invalidatedKeys(invalidate)).not.toContainEqual(projectQueryKeys.detail(1));
    });

    it('サーバーに届かないとき・そのほかのエラー', async () => {
      vi.mocked(createImageGeneration).mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const { result } = await renderLoaded();

      typeAndSubmit(result);
      await waitFor(() =>
        expect(form(result).sendError).toBe(
          '生成を始められませんでした（サーバーに接続できませんでした）',
        ),
      );

      vi.mocked(createImageGeneration).mockRejectedValueOnce(new ApiError(500, 'x'));
      act(() => form(result).onSubmit());
      await waitFor(() => expect(form(result).sendError).toBe('生成を始められませんでした（500）'));
    });
  });

  describe('一覧', () => {
    it('生成を一覧の1件にして渡す', async () => {
      vi.mocked(fetchImageGenerations).mockResolvedValue([
        queuedGeneration({ id: 32, queue_position: 1 }),
        imageGeneration(),
      ]);
      const { result } = await renderLoaded();

      expect(result.current.viewProps.list.items.map((item) => [item.id, item.statusText])).toEqual(
        [
          [32, '待ち（前に1件）'],
          [30, '完了'],
        ],
      );
      expect(result.current.viewProps.list.emptyMessage).toBe('まだ画像を生成していません');
    });

    it('待ち・生成中の生成がある間は 2 秒ごとに取り直し、すべて終わったら止める', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.mocked(fetchImageGenerations)
        .mockResolvedValueOnce([queuedGeneration()])
        .mockResolvedValueOnce([runningGeneration()])
        .mockResolvedValue([imageGeneration()]);
      const { result } = await renderLoaded();
      expect(result.current.viewProps.list.items[0].status).toBe('queued');

      await act(() => vi.advanceTimersByTimeAsync(2000));
      await waitFor(() => expect(result.current.viewProps.list.items[0].status).toBe('running'));
      await act(() => vi.advanceTimersByTimeAsync(2000));
      await waitFor(() => expect(result.current.viewProps.list.items[0].status).toBe('completed'));
      expect(fetchImageGenerations).toHaveBeenCalledTimes(3);

      await act(() => vi.advanceTimersByTimeAsync(6000));
      expect(fetchImageGenerations).toHaveBeenCalledTimes(3);
    });

    it('取り直しが失敗したら、待ち・生成中の生成があっても 2 秒ごとの取り直しを止める', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.mocked(fetchImageGenerations)
        .mockResolvedValueOnce([queuedGeneration()])
        .mockRejectedValue(new ApiError(500, 'x'));
      const { result } = await renderLoaded();

      await act(() => vi.advanceTimersByTimeAsync(2000));
      await waitFor(() => expect(result.current.viewProps.list.status?.kind).toBe('error'));
      expect(fetchImageGenerations).toHaveBeenCalledTimes(2);

      await act(() => vi.advanceTimersByTimeAsync(6000));
      expect(fetchImageGenerations).toHaveBeenCalledTimes(2);
    });

    it('完了・失敗・取り消しだけなら取り直さない', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.mocked(fetchImageGenerations).mockResolvedValue([
        imageGeneration(),
        imageGeneration({ id: 29, status: 'error', images: [] }),
      ]);
      await renderLoaded();

      await act(() => vi.advanceTimersByTimeAsync(6000));
      expect(fetchImageGenerations).toHaveBeenCalledTimes(1);
    });

    it('生成中の経過時間を 1 秒ごとに数え直す', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const started = new Date(Date.now() - 10_000).toISOString();
      vi.mocked(fetchImageGenerations).mockResolvedValue([
        runningGeneration({ started_at: started }),
      ]);
      const { result } = await renderLoaded();
      await act(() => vi.advanceTimersByTimeAsync(0));
      const before = result.current.viewProps.list.items[0].statusText;
      expect(before).toMatch(/^生成中（1[01]秒）$/);

      await act(() => vi.advanceTimersByTimeAsync(3000));
      const seconds = (text: string) => Number(/（(\d+)秒）/.exec(text)?.[1]);
      expect(seconds(result.current.viewProps.list.items[0].statusText)).toBe(seconds(before) + 3);
    });

    it('読み込みのエラーは「読み込めませんでした」と再読み込み', async () => {
      vi.mocked(fetchImageGenerations).mockRejectedValueOnce(new ApiError(500, 'x'));
      const { result } = renderPresenter();

      await waitFor(() =>
        expect(result.current.viewProps.list.status).toEqual({
          kind: 'error',
          message: '生成の一覧を読み込めませんでした（500）',
        }),
      );

      vi.mocked(fetchImageGenerations).mockResolvedValue([imageGeneration()]);
      act(() => result.current.viewProps.list.onReload());
      await waitFor(() => expect(result.current.viewProps.list.items).toHaveLength(1));
      expect(result.current.viewProps.list.status).toBeNull();
    });

    it('読み込みが 403 なら、プロジェクトの情報を取り直す', async () => {
      vi.mocked(fetchImageGenerations).mockRejectedValue(new ApiError(403, 'x'));
      const { invalidate } = renderPresenter();

      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1)),
      );
    });
  });

  describe('同じ設定で入力', () => {
    it('設定（シードも）を入力に写し、入力欄までスクロールする合図を出す', async () => {
      vi.mocked(fetchImageGenerations).mockResolvedValue([
        imageGeneration({
          prompt: 'a dog',
          model: MODEL_XL,
          loras: [{ name: LORA_STYLE, strength: 0.5 }],
          sampler: 'euler',
          steps: 20,
          cfg: 7,
          seed: 99,
          batch_size: 2,
        }),
      ]);
      const { result } = await renderLoaded();
      expect(form(result).scrollRequest).toBe(0);

      act(() => result.current.viewProps.list.onReuse(30));

      expect(form(result).values).toMatchObject({
        prompt: 'a dog',
        model: MODEL_XL,
        sampler: 'euler',
        steps: '20',
        cfg: '7.0',
        seed: '99',
        batchSize: '2',
      });
      expect(form(result).loras.map((row) => [row.name, row.strength])).toEqual([
        [LORA_STYLE, '0.5'],
      ]);
      expect(form(result).notice).toBeNull();
      expect(form(result).scrollRequest).toBe(1);
    });

    it('使えないモデル・LoRA は写さず、その旨を出す', async () => {
      vi.mocked(fetchImageGenerations).mockResolvedValue([
        imageGeneration({
          model: 'old.safetensors',
          loras: [
            { name: 'old-lora.safetensors', strength: 1 },
            { name: LORA_LCM, strength: 1 },
          ],
        }),
      ]);
      const { result } = await renderLoaded();

      act(() => result.current.viewProps.list.onReuse(30));

      expect(form(result).values.model).toBe(MODEL_V15);
      expect(form(result).loras.map((row) => row.name)).toEqual([LORA_LCM]);
      expect(form(result).notice).toBe(UNAVAILABLE_SETTINGS_NOTICE);
    });
  });

  describe('取り消し', () => {
    it('確認を出さずに取り消し、一覧を取り直す', async () => {
      vi.mocked(fetchImageGenerations).mockResolvedValue([runningGeneration()]);
      vi.mocked(cancelImageGeneration).mockResolvedValue(
        imageGeneration({ status: 'canceled', images: [] }),
      );
      const { result, invalidate } = await renderLoaded();

      act(() => result.current.viewProps.list.onCancel(30));

      await waitFor(() => expect(cancelImageGeneration).toHaveBeenCalledWith(1, 30));
      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(imageQueryKeys.generations(1)),
      );
      expect(result.current.viewProps.list.confirm).toBeNull();
      expect(result.current.viewProps.list.message).toBeNull();
    });

    it('409 のときは一覧の上に API のメッセージを出し、一覧を取り直す', async () => {
      vi.mocked(fetchImageGenerations).mockResolvedValue([runningGeneration()]);
      vi.mocked(cancelImageGeneration).mockRejectedValue(
        new ApiError(409, 'x', { detail: '待ち・生成中の生成だけ取り消せます' }),
      );
      const { result, invalidate } = await renderLoaded();

      act(() => result.current.viewProps.list.onCancel(30));

      await waitFor(() =>
        expect(result.current.viewProps.list.message).toBe('待ち・生成中の生成だけ取り消せます'),
      );
      expect(invalidatedKeys(invalidate)).toContainEqual(imageQueryKeys.generations(1));
    });
  });

  describe('削除', () => {
    it('確認のダイアログを出し、削除して一覧を取り直す', async () => {
      vi.mocked(fetchImageGenerations).mockResolvedValue([imageGeneration()]);
      vi.mocked(deleteImageGeneration).mockResolvedValue();
      const { result, invalidate } = await renderLoaded();

      act(() => result.current.viewProps.list.onDelete(30));
      expect(result.current.viewProps.list.confirm).toMatchObject({
        title: '生成を削除する',
        message: 'この生成を削除します。画像も見られなくなります',
        confirmLabel: '削除する',
      });
      expect(deleteImageGeneration).not.toHaveBeenCalled();

      act(() => result.current.viewProps.list.confirm?.onConfirm());

      await waitFor(() => expect(deleteImageGeneration).toHaveBeenCalledWith(1, 30));
      await waitFor(() => expect(result.current.viewProps.list.confirm).toBeNull());
      expect(invalidatedKeys(invalidate)).toContainEqual(imageQueryKeys.generations(1));
    });

    it('キャンセルすると削除しない', async () => {
      vi.mocked(fetchImageGenerations).mockResolvedValue([imageGeneration()]);
      const { result } = await renderLoaded();

      act(() => result.current.viewProps.list.onDelete(30));
      act(() => result.current.viewProps.list.confirm?.onCancel());

      expect(result.current.viewProps.list.confirm).toBeNull();
      expect(deleteImageGeneration).not.toHaveBeenCalled();
    });

    it('409 のときは API のメッセージを出し、一覧を取り直す', async () => {
      vi.mocked(fetchImageGenerations).mockResolvedValue([imageGeneration()]);
      vi.mocked(deleteImageGeneration).mockRejectedValue(
        new ApiError(409, 'x', {
          detail: '生成中は削除できません。取り消してから削除してください',
        }),
      );
      const { result, invalidate } = await renderLoaded();

      act(() => result.current.viewProps.list.onDelete(30));
      act(() => result.current.viewProps.list.confirm?.onConfirm());

      await waitFor(() =>
        expect(result.current.viewProps.list.message).toBe(
          '生成中は削除できません。取り消してから削除してください',
        ),
      );
      expect(result.current.viewProps.list.confirm).toBeNull();
      expect(invalidatedKeys(invalidate)).toContainEqual(imageQueryKeys.generations(1));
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

// 送っている途中に、ほかのプロジェクトへ切り替えたときの動き（14_screen_image.md の「実装で決めた点」）。
// 画面は作り直されないため、前のプロジェクトの送信の結果を、移った先の画面に出さない。取り直しは送ったプロジェクトで行う
describe('useImagesPresenter（送っている途中の切り替え）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchImageGenerations).mockResolvedValue([]);
    withProject();
  });

  /** プロジェクト 2 へ切り替え、一覧を読み込むまで待つ */
  async function switchToProject2(rendered: Awaited<ReturnType<typeof renderLoaded>>) {
    withProject({ id: 2 });
    rendered.rerender();
    await waitFor(() => expect(fetchImageGenerations).toHaveBeenCalledWith(2));
    await waitFor(() => expect(rendered.result.current.viewProps.list.status).toBeNull());
  }

  it('生成の送信の途中に切り替えたら、移った先では押せる。成功したら送ったプロジェクトの一覧を取り直す', async () => {
    const create = deferred<ReturnType<typeof queuedGeneration>>();
    vi.mocked(createImageGeneration).mockReturnValue(create.promise);
    const rendered = await renderLoaded();
    const { result, invalidate } = rendered;
    typeAndSubmit(result);
    await waitFor(() => expect(form(result).submitting).toBe(true));

    await switchToProject2(rendered);
    expect(form(result).submitting).toBe(false);

    await act(async () => create.resolve(queuedGeneration()));

    expect(invalidatedKeys(invalidate)).toContainEqual(imageQueryKeys.generations(1));
    expect(invalidatedKeys(invalidate)).not.toContainEqual(imageQueryKeys.generations(2));
    expect(form(result).submitting).toBe(false);
  });

  it.each([
    [400, 'この LoRA はこのプロジェクトでは使えません：x'],
    [403, 'この機能はこのプロジェクトでは使えません'],
  ])(
    '生成の送信の途中に切り替えたら、%d で失敗しても移った先にエラーを出さず、送ったプロジェクトの情報を取り直す',
    async (status, detail) => {
      const create = deferred<ReturnType<typeof queuedGeneration>>();
      vi.mocked(createImageGeneration).mockReturnValue(create.promise);
      const rendered = await renderLoaded();
      const { result, invalidate } = rendered;
      typeAndSubmit(result);
      await waitFor(() => expect(form(result).submitting).toBe(true));
      await switchToProject2(rendered);

      await act(async () => create.reject(new ApiError(status, 'x', { detail })));

      expect(form(result).sendError).toBeNull();
      expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1));
      expect(invalidatedKeys(invalidate)).not.toContainEqual(projectQueryKeys.detail(2));
    },
  );

  it('取り消しの途中に切り替えたら、移った先のボタンを押せなくしない。失敗しても移った先にエラーを出さない', async () => {
    vi.mocked(fetchImageGenerations).mockResolvedValue([runningGeneration()]);
    const cancel = deferred<ReturnType<typeof imageGeneration>>();
    vi.mocked(cancelImageGeneration).mockReturnValue(cancel.promise);
    const rendered = await renderLoaded();
    const { result, invalidate } = rendered;
    act(() => result.current.viewProps.list.onCancel(30));
    await waitFor(() => expect(result.current.viewProps.list.busyId).toBe(30));

    await switchToProject2(rendered);
    expect(result.current.viewProps.list.busyId).toBeNull();

    await act(async () =>
      cancel.reject(new ApiError(409, 'x', { detail: '待ち・生成中の生成だけ取り消せます' })),
    );

    expect(result.current.viewProps.list.message).toBeNull();
    expect(invalidatedKeys(invalidate)).toContainEqual(imageQueryKeys.generations(1));
    expect(invalidatedKeys(invalidate)).not.toContainEqual(imageQueryKeys.generations(2));
  });

  it('削除の途中に切り替えたら、移った先の画面を動かさない。送ったプロジェクトの一覧を取り直す', async () => {
    vi.mocked(fetchImageGenerations).mockResolvedValue([imageGeneration()]);
    const remove = deferred<void>();
    vi.mocked(deleteImageGeneration).mockReturnValue(remove.promise);
    const rendered = await renderLoaded();
    const { result, invalidate } = rendered;
    act(() => result.current.viewProps.list.onDelete(30));
    act(() => result.current.viewProps.list.confirm?.onConfirm());
    await waitFor(() => expect(result.current.viewProps.list.busyId).toBe(30));

    await switchToProject2(rendered);
    expect(result.current.viewProps.list.busyId).toBeNull();
    expect(result.current.viewProps.list.confirm).toBeNull();

    // 移った先で削除の確認を開いても、前の送信の終わりで閉じない
    act(() => result.current.viewProps.list.onDelete(30));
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
    expect(invalidatedKeys(invalidate)).toContainEqual(imageQueryKeys.generations(1));
    expect(invalidatedKeys(invalidate)).not.toContainEqual(imageQueryKeys.generations(2));
  });
});
