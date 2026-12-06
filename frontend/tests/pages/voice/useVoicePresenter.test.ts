import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useProjectOutletContext } from '../../../src/layouts/ProjectLayout/projectOutletContext';
import { useVoicePresenter } from '../../../src/pages/voice/useVoicePresenter';
import { VOICE_LICENSE_NOTICE } from '../../../src/pages/voice/voiceLicense';
import { projectQueryKeys } from '../../../src/services/projects/queryKeys';
import type { ProjectResponse } from '../../../src/services/projects/types';
import { voiceQueryKeys } from '../../../src/services/voice/queryKeys';
import {
  cancelVoiceGeneration,
  createVoiceGeneration,
  deleteVoiceGeneration,
  fetchVoiceGenerations,
  fetchVoices,
} from '../../../src/services/voice/voiceApi';
import {
  VOICES,
  queuedVoiceGeneration,
  runningVoiceGeneration,
  voiceGeneration,
} from '../../helpers/voiceFixtures';
import { createTestQueryClient, createWrapper } from '../../helpers/queryClient';

vi.mock('../../../src/layouts/ProjectLayout/projectOutletContext', () => ({
  useProjectOutletContext: vi.fn(),
}));
vi.mock('../../../src/services/voice/voiceApi', () => ({
  fetchVoices: vi.fn(),
  fetchVoiceGenerations: vi.fn(),
  createVoiceGeneration: vi.fn(),
  cancelVoiceGeneration: vi.fn(),
  deleteVoiceGeneration: vi.fn(),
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
    sound: false,
    voice: true,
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
  const hook = renderHook(() => useVoicePresenter(), {
    wrapper: createWrapper({}, queryClient),
  });
  return { ...hook, invalidate };
}

type Result = ReturnType<typeof renderPresenter>['result'];

/** 声の一覧と生成の一覧を読み込むまで待つ */
async function renderLoaded() {
  const rendered = renderPresenter();
  await waitFor(() => {
    expect(rendered.result.current.viewProps.list.status).toBeNull();
    expect(rendered.result.current.viewProps.form.voiceSelect.kind).toBe('ready');
  });
  return rendered;
}

function form(result: Result) {
  return result.current.viewProps.form;
}

/** 文章を入れて「生成する」を押す */
function typeAndSubmit(result: Result, text = 'こんにちは。') {
  act(() => form(result).onFieldChange('text', text));
  act(() => form(result).onSubmit());
}

function invalidatedKeys(invalidate: ReturnType<typeof renderPresenter>['invalidate']) {
  return invalidate.mock.calls.map(([filters]) => filters?.queryKey);
}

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

describe('useVoicePresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchVoices).mockResolvedValue(VOICES);
    vi.mocked(fetchVoiceGenerations).mockResolvedValue([]);
    withProject();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('ボイスが無効なプロジェクトでは「この機能はこのプロジェクトでは使えません」を出し、何も取得しない', () => {
    withProject({ features: { ...PROJECT.features, voice: false } });
    const { result } = renderPresenter();

    expect(result.current.disabledViewProps).toEqual({
      title: 'ボイス',
      message: 'この機能はこのプロジェクトでは使えません',
    });
    expect(fetchVoices).not.toHaveBeenCalled();
    expect(fetchVoiceGenerations).not.toHaveBeenCalled();
  });

  it('見出しと、ライセンスの説明を渡す', async () => {
    const { result } = await renderLoaded();

    expect(result.current.disabledViewProps).toBeNull();
    expect(result.current.viewProps.title).toBe('ボイス');
    expect(result.current.viewProps.license).toBe(VOICE_LICENSE_NOTICE);
  });

  describe('入力', () => {
    it('最初の値：一覧の最初の声と Neutral、数は 1.0。範囲・説明・目安', async () => {
      const { result } = await renderLoaded();

      expect(form(result).values).toEqual({
        text: '',
        voice: 'jvnv-F1-jp',
        style: 'Neutral',
        speed: '1.0',
        styleWeight: '1.0',
        pitch: '1.0',
      });
      expect(form(result).voiceSelect).toEqual({
        kind: 'ready',
        voiceOptions: ['jvnv-F1-jp', 'jvnv-M1-jp'],
        styleOptions: ['Angry', 'Happy', 'Neutral', 'Sad'],
      });
      expect(form(result).numbers).toEqual({
        speed: { min: 0.5, max: 2, note: '大きいほど速く読みます' },
        styleWeight: {
          min: 0,
          max: 10,
          note: '大きいほどスタイルが強く出ます。大きすぎると声が崩れることがあります',
        },
        pitch: { min: 0.7, max: 1.3, note: '1.0 以外にすると、生成が数秒長くなります' },
      });
      expect(form(result).step).toBe(0.1);
      expect(form(result).hint).toBe(
        '目安：短い文で約 10 秒、長い文は読み上げの長さとほぼ同じ時間（速さ 1.0）。最初の 1 本は、モデルの読み込みで約 1 分長くなります（ほかの生成を待つ時間は含みません）',
      );
      expect(form(result).textNote).toBe('改行すると、行ごとに読み、間に短い無音が入ります');
      expect(form(result).canSubmit).toBe(true);
    });

    it('文字数を出す', async () => {
      const { result } = await renderLoaded();
      expect(form(result).textLength).toBe('0 / 300');

      act(() => form(result).onFieldChange('text', 'こんにちは。'));

      expect(form(result).textLength).toBe('6 / 300');
    });

    it('声を変えたら、スタイルの選択肢を変え、今のスタイルがなければ Neutral にする', async () => {
      const { result } = await renderLoaded();
      act(() => form(result).onFieldChange('style', 'Happy'));
      expect(form(result).values).toMatchObject({ voice: 'jvnv-F1-jp', style: 'Happy' });

      // Happy は M1 にもある → そのまま
      act(() => form(result).onVoiceChange('jvnv-M1-jp'));
      expect(form(result).values).toMatchObject({ voice: 'jvnv-M1-jp', style: 'Happy' });
      expect(form(result).voiceSelect).toMatchObject({
        styleOptions: ['Happy', 'Neutral', 'Surprise'],
      });

      // Surprise は F1 にない → Neutral
      act(() => form(result).onFieldChange('style', 'Surprise'));
      act(() => form(result).onVoiceChange('jvnv-F1-jp'));
      expect(form(result).values).toMatchObject({ voice: 'jvnv-F1-jp', style: 'Neutral' });
    });

    it('「生成する」を押すまでは確認の理由を出さず、押したら出して送らない', async () => {
      const { result } = await renderLoaded();
      act(() => form(result).onFieldChange('pitch', '2'));
      expect(form(result).errors.pitch).toBeNull();

      act(() => form(result).onSubmit());

      expect(form(result).errors).toEqual({
        text: '文章を入力してください',
        voice: null,
        style: null,
        speed: null,
        styleWeight: null,
        pitch: '声の高さは 0.7〜1.3 の数で入力してください（小数第 1 位まで）',
      });
      expect(createVoiceGeneration).not.toHaveBeenCalled();
    });

    it('本文を送り、一覧を取り直す。入力は残す', async () => {
      vi.mocked(createVoiceGeneration).mockResolvedValue(queuedVoiceGeneration());
      const { result, invalidate } = await renderLoaded();
      act(() => form(result).onFieldChange('speed', '1.2'));
      act(() => form(result).onFieldChange('styleWeight', '3'));
      act(() => form(result).onFieldChange('pitch', '0.9'));

      typeAndSubmit(result, '一行目\n二行目');

      await waitFor(() =>
        expect(createVoiceGeneration).toHaveBeenCalledWith(1, {
          text: '一行目\n二行目',
          voice: 'jvnv-F1-jp',
          style: 'Neutral',
          speed: 1.2,
          style_weight: 3,
          pitch: 0.9,
        }),
      );
      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(voiceQueryKeys.generations(1)),
      );
      expect(form(result).values.text).toBe('一行目\n二行目');
    });

    it('送っている間は「生成する」を押せず、2 回目は送らない', async () => {
      const create = deferred<ReturnType<typeof queuedVoiceGeneration>>();
      vi.mocked(createVoiceGeneration).mockReturnValue(create.promise);
      const { result } = await renderLoaded();

      typeAndSubmit(result);
      await waitFor(() => expect(form(result).canSubmit).toBe(false));
      act(() => form(result).onSubmit());
      expect(createVoiceGeneration).toHaveBeenCalledTimes(1);

      await act(async () => create.resolve(queuedVoiceGeneration()));
      await waitFor(() => expect(form(result).canSubmit).toBe(true));
    });

    it('400：API のメッセージを出し、声の一覧を取り直す', async () => {
      vi.mocked(createVoiceGeneration).mockRejectedValue(
        new ApiError(400, 'x', { detail: '声「jvnv-F1-jp」にスタイル「Neutral」がありません' }),
      );
      const { result, invalidate } = await renderLoaded();

      typeAndSubmit(result);

      await waitFor(() =>
        expect(form(result).sendError).toBe('声「jvnv-F1-jp」にスタイル「Neutral」がありません'),
      );
      expect(invalidatedKeys(invalidate)).toContainEqual(voiceQueryKeys.voices(1));
      await waitFor(() => expect(fetchVoices).toHaveBeenCalledTimes(2));
    });

    it('403：プロジェクトの情報を取り直す', async () => {
      vi.mocked(createVoiceGeneration).mockRejectedValue(
        new ApiError(403, 'x', { detail: 'この機能はこのプロジェクトでは使えません' }),
      );
      const { result, invalidate } = await renderLoaded();

      typeAndSubmit(result);

      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1)),
      );
    });

    it.each([
      [409, '生成の待ちは 3 件までです。終わるまで待ってください'],
      [503, 'ボイスのサービスに接続できません'],
    ])('%s：API のメッセージを出す（取り直さない）', async (status, detail) => {
      vi.mocked(createVoiceGeneration).mockRejectedValue(new ApiError(status, 'x', { detail }));
      const { result, invalidate } = await renderLoaded();

      typeAndSubmit(result);

      await waitFor(() => expect(form(result).sendError).toBe(detail));
      expect(invalidatedKeys(invalidate)).not.toContainEqual(projectQueryKeys.detail(1));
      expect(invalidatedKeys(invalidate)).not.toContainEqual(voiceQueryKeys.voices(1));
    });

    it('サーバーに届かないとき', async () => {
      vi.mocked(createVoiceGeneration).mockRejectedValue(new TypeError('Failed to fetch'));
      const { result } = await renderLoaded();

      typeAndSubmit(result);

      await waitFor(() =>
        expect(form(result).sendError).toBe(
          '生成を始められませんでした（サーバーに接続できませんでした）',
        ),
      );
    });
  });

  describe('声の一覧', () => {
    it('読み込み中は選択欄を読み込み中にし、「生成する」を押せない', async () => {
      const voices = deferred<typeof VOICES>();
      vi.mocked(fetchVoices).mockReturnValue(voices.promise);
      const { result } = renderPresenter();

      expect(form(result).voiceSelect).toEqual({ kind: 'loading' });
      expect(form(result).canSubmit).toBe(false);
      act(() => form(result).onSubmit());
      expect(createVoiceGeneration).not.toHaveBeenCalled();

      await act(async () => voices.resolve(VOICES));
      await waitFor(() => expect(form(result).voiceSelect.kind).toBe('ready'));
      expect(form(result).canSubmit).toBe(true);
    });

    it('声が 1 つもないときは知らせを出し、「生成する」を押せない', async () => {
      vi.mocked(fetchVoices).mockResolvedValue([]);
      const { result } = renderPresenter();

      await waitFor(() =>
        expect(form(result).voiceSelect).toEqual({
          kind: 'empty',
          message: '声のモデルがありません。管理者に、声のモデルを置くよう伝えてください',
        }),
      );
      expect(form(result).canSubmit).toBe(false);
    });

    it('読み込みのエラーは「読み込めませんでした」と再読み込み。「生成する」は押せない。生成の一覧は出す', async () => {
      vi.mocked(fetchVoices).mockRejectedValueOnce(
        new ApiError(503, 'x', { detail: 'ボイスのサービスに接続できません' }),
      );
      vi.mocked(fetchVoiceGenerations).mockResolvedValue([voiceGeneration()]);
      const { result } = renderPresenter();

      await waitFor(() =>
        expect(form(result).voiceSelect).toEqual({
          kind: 'error',
          message: '声の一覧を読み込めませんでした（503）',
        }),
      );
      expect(form(result).canSubmit).toBe(false);
      await waitFor(() => expect(result.current.viewProps.list.items).toHaveLength(1));

      act(() => form(result).onReloadVoices());
      await waitFor(() => expect(form(result).voiceSelect.kind).toBe('ready'));
      expect(form(result).canSubmit).toBe(true);
    });

    it('通信のエラーの文言', async () => {
      vi.mocked(fetchVoices).mockRejectedValue(new TypeError('Failed to fetch'));
      const { result } = renderPresenter();

      await waitFor(
        () =>
          expect(form(result).voiceSelect).toEqual({
            kind: 'error',
            message: '声の一覧を読み込めませんでした（サーバーに接続できませんでした）',
          }),
        { timeout: 3000 },
      );
    });

    it('2 秒ごとには取り直さない（生成の一覧を取り直している間も）', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.mocked(fetchVoiceGenerations)
        .mockResolvedValueOnce([queuedVoiceGeneration()])
        .mockResolvedValue([voiceGeneration()]);
      const { result } = await renderLoaded();

      await act(() => vi.advanceTimersByTimeAsync(4000));
      await waitFor(() => expect(result.current.viewProps.list.items[0].status).toBe('completed'));
      expect(fetchVoices).toHaveBeenCalledTimes(1);
    });

    it('読み込みが 403 なら、プロジェクトの情報を取り直す', async () => {
      vi.mocked(fetchVoices).mockRejectedValue(new ApiError(403, 'x'));
      const { invalidate } = renderPresenter();

      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1)),
      );
    });
  });

  describe('一覧', () => {
    it('生成を一覧の1件にして渡す（完了した生成は音のアドレスと長さ）', async () => {
      vi.mocked(fetchVoiceGenerations).mockResolvedValue([
        queuedVoiceGeneration({ id: 13, queue_position: 1 }),
        voiceGeneration(),
      ]);
      const { result } = await renderLoaded();

      const items = result.current.viewProps.list.items;
      expect(items.map((item) => [item.id, item.statusText])).toEqual([
        [13, '待ち（前に1件）'],
        [12, '完了'],
      ]);
      expect(items[1].audio).toEqual({
        src: '/api/projects/1/voice-generations/12/audio',
        fileName: 'voice-12.flac',
        duration: '4.2 秒',
      });
      expect(result.current.viewProps.list.emptyMessage).toBe('まだボイスを生成していません');
    });

    it('待ち・生成中の生成がある間は 2 秒ごとに取り直し、すべて終わったら止める', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.mocked(fetchVoiceGenerations)
        .mockResolvedValueOnce([queuedVoiceGeneration()])
        .mockResolvedValueOnce([runningVoiceGeneration()])
        .mockResolvedValue([voiceGeneration()]);
      const { result } = await renderLoaded();
      expect(result.current.viewProps.list.items[0].status).toBe('queued');

      await act(() => vi.advanceTimersByTimeAsync(2000));
      await waitFor(() => expect(result.current.viewProps.list.items[0].status).toBe('running'));
      await act(() => vi.advanceTimersByTimeAsync(2000));
      await waitFor(() => expect(result.current.viewProps.list.items[0].status).toBe('completed'));
      expect(fetchVoiceGenerations).toHaveBeenCalledTimes(3);

      await act(() => vi.advanceTimersByTimeAsync(6000));
      expect(fetchVoiceGenerations).toHaveBeenCalledTimes(3);
    });

    it('読み込みのエラーは「読み込めませんでした」と再読み込み', async () => {
      vi.mocked(fetchVoiceGenerations).mockRejectedValueOnce(new ApiError(500, 'x'));
      const { result } = renderPresenter();

      await waitFor(() =>
        expect(result.current.viewProps.list.status).toEqual({
          kind: 'error',
          message: '生成の一覧を読み込めませんでした（500）',
        }),
      );

      vi.mocked(fetchVoiceGenerations).mockResolvedValue([voiceGeneration()]);
      act(() => result.current.viewProps.list.onReload());
      await waitFor(() => expect(result.current.viewProps.list.items).toHaveLength(1));
    });

    it('読み込みが 403 なら、プロジェクトの情報を取り直す', async () => {
      vi.mocked(fetchVoiceGenerations).mockRejectedValue(new ApiError(403, 'x'));
      const { invalidate } = renderPresenter();

      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(projectQueryKeys.detail(1)),
      );
    });
  });

  describe('同じ設定で入力', () => {
    it('設定を写し、入力欄までスクロールする合図を出す', async () => {
      vi.mocked(fetchVoiceGenerations).mockResolvedValue([
        voiceGeneration({
          text: '写す文章',
          voice: 'jvnv-M1-jp',
          style: 'Surprise',
          speed: 1.5,
          style_weight: 3,
          pitch: 0.9,
        }),
      ]);
      const { result } = await renderLoaded();
      expect(form(result).scrollRequest).toBe(0);

      act(() => result.current.viewProps.list.onReuse(12));

      expect(form(result).values).toEqual({
        text: '写す文章',
        voice: 'jvnv-M1-jp',
        style: 'Surprise',
        speed: '1.5',
        styleWeight: '3.0',
        pitch: '0.9',
      });
      expect(form(result).scrollRequest).toBe(1);
    });

    it('声が今の一覧にないときも、そのまま写す（選択肢の先頭に足す）', async () => {
      vi.mocked(fetchVoiceGenerations).mockResolvedValue([
        voiceGeneration({ voice: 'gone-voice', style: 'Calm' }),
      ]);
      const { result } = await renderLoaded();

      act(() => result.current.viewProps.list.onReuse(12));

      expect(form(result).values).toMatchObject({ voice: 'gone-voice', style: 'Calm' });
      expect(form(result).voiceSelect).toEqual({
        kind: 'ready',
        voiceOptions: ['gone-voice', 'jvnv-F1-jp', 'jvnv-M1-jp'],
        styleOptions: ['Calm'],
      });
    });
  });

  it('ほかのプロジェクトへ移ったら、入力・メッセージ・削除の確認を捨て、移った先の一覧を取得する', async () => {
    vi.mocked(fetchVoiceGenerations).mockResolvedValue([voiceGeneration()]);
    vi.mocked(createVoiceGeneration).mockRejectedValue(
      new ApiError(409, 'x', { detail: '生成の待ちは 3 件までです。終わるまで待ってください' }),
    );
    const { result, rerender } = await renderLoaded();
    typeAndSubmit(result, '文章');
    await waitFor(() => expect(form(result).sendError).not.toBeNull());
    act(() => result.current.viewProps.list.onDelete(12));
    expect(result.current.viewProps.list.confirm).not.toBeNull();

    withProject({ id: 2 });
    rerender();

    expect(form(result).values.text).toBe('');
    expect(form(result).sendError).toBeNull();
    expect(form(result).errors.text).toBeNull();
    expect(result.current.viewProps.list.confirm).toBeNull();
    await waitFor(() => expect(fetchVoiceGenerations).toHaveBeenCalledWith(2));
    await waitFor(() => expect(fetchVoices).toHaveBeenCalledWith(2));
  });

  describe('取り消し・削除', () => {
    it('取り消しは確認を出さずに送り、一覧を取り直す', async () => {
      vi.mocked(fetchVoiceGenerations).mockResolvedValue([runningVoiceGeneration()]);
      vi.mocked(cancelVoiceGeneration).mockResolvedValue(voiceGeneration({ status: 'canceled' }));
      const { result, invalidate } = await renderLoaded();

      act(() => result.current.viewProps.list.onCancel(12));

      await waitFor(() => expect(cancelVoiceGeneration).toHaveBeenCalledWith(1, 12));
      await waitFor(() =>
        expect(invalidatedKeys(invalidate)).toContainEqual(voiceQueryKeys.generations(1)),
      );
      expect(result.current.viewProps.list.confirm).toBeNull();
    });

    it('取り消しが 409 なら、一覧の上に API のメッセージを出す', async () => {
      vi.mocked(fetchVoiceGenerations).mockResolvedValue([runningVoiceGeneration()]);
      vi.mocked(cancelVoiceGeneration).mockRejectedValue(
        new ApiError(409, 'x', { detail: '待ち・生成中の生成だけ取り消せます' }),
      );
      const { result } = await renderLoaded();

      act(() => result.current.viewProps.list.onCancel(12));

      await waitFor(() =>
        expect(result.current.viewProps.list.message).toBe('待ち・生成中の生成だけ取り消せます'),
      );
    });

    it('削除は確認のダイアログを出し、削除して一覧を取り直す', async () => {
      vi.mocked(fetchVoiceGenerations).mockResolvedValue([voiceGeneration()]);
      vi.mocked(deleteVoiceGeneration).mockResolvedValue();
      const { result, invalidate } = await renderLoaded();

      act(() => result.current.viewProps.list.onDelete(12));
      expect(result.current.viewProps.list.confirm).toMatchObject({
        title: '生成を削除する',
        message: 'この生成を削除します。音も聞けなくなります',
        confirmLabel: '削除する',
      });
      expect(deleteVoiceGeneration).not.toHaveBeenCalled();

      act(() => result.current.viewProps.list.confirm?.onConfirm());

      await waitFor(() => expect(deleteVoiceGeneration).toHaveBeenCalledWith(1, 12));
      await waitFor(() => expect(result.current.viewProps.list.confirm).toBeNull());
      expect(invalidatedKeys(invalidate)).toContainEqual(voiceQueryKeys.generations(1));
    });

    it('削除の確認でキャンセルすると削除しない', async () => {
      vi.mocked(fetchVoiceGenerations).mockResolvedValue([voiceGeneration()]);
      const { result } = await renderLoaded();

      act(() => result.current.viewProps.list.onDelete(12));
      act(() => result.current.viewProps.list.confirm?.onCancel());

      expect(result.current.viewProps.list.confirm).toBeNull();
      expect(deleteVoiceGeneration).not.toHaveBeenCalled();
    });

    it('削除が 409 なら API のメッセージを出す', async () => {
      vi.mocked(fetchVoiceGenerations).mockResolvedValue([voiceGeneration()]);
      vi.mocked(deleteVoiceGeneration).mockRejectedValue(
        new ApiError(409, 'x', {
          detail: '生成中は削除できません。取り消してから削除してください',
        }),
      );
      const { result } = await renderLoaded();

      act(() => result.current.viewProps.list.onDelete(12));
      act(() => result.current.viewProps.list.confirm?.onConfirm());

      await waitFor(() =>
        expect(result.current.viewProps.list.message).toBe(
          '生成中は削除できません。取り消してから削除してください',
        ),
      );
    });
  });
});

// 送っている途中に、ほかのプロジェクトへ切り替えたときの動き（1A_screen_voice.md の「3.」。効果音と同じ）
describe('useVoicePresenter（送っている途中の切り替え）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchVoices).mockResolvedValue(VOICES);
    vi.mocked(fetchVoiceGenerations).mockResolvedValue([]);
    withProject();
  });

  /** プロジェクト 2 へ切り替え、一覧を読み込むまで待つ */
  async function switchToProject2(rendered: Awaited<ReturnType<typeof renderLoaded>>) {
    withProject({ id: 2 });
    rendered.rerender();
    await waitFor(() => expect(fetchVoiceGenerations).toHaveBeenCalledWith(2));
    await waitFor(() => {
      expect(rendered.result.current.viewProps.list.status).toBeNull();
      expect(rendered.result.current.viewProps.form.voiceSelect.kind).toBe('ready');
    });
  }

  it('生成の送信の途中に切り替えたら、移った先では押せる。成功したら送ったプロジェクトの一覧を取り直す', async () => {
    const create = deferred<ReturnType<typeof queuedVoiceGeneration>>();
    vi.mocked(createVoiceGeneration).mockReturnValue(create.promise);
    const rendered = await renderLoaded();
    const { result, invalidate } = rendered;
    typeAndSubmit(result);
    await waitFor(() => expect(form(result).canSubmit).toBe(false));

    await switchToProject2(rendered);
    expect(form(result).canSubmit).toBe(true);

    await act(async () => create.resolve(queuedVoiceGeneration()));

    expect(invalidatedKeys(invalidate)).toContainEqual(voiceQueryKeys.generations(1));
    expect(invalidatedKeys(invalidate)).not.toContainEqual(voiceQueryKeys.generations(2));
  });

  it('生成の送信の途中に切り替えたら、失敗しても移った先にエラーを出さない（400 は送ったプロジェクトの声の一覧を取り直す）', async () => {
    const create = deferred<ReturnType<typeof queuedVoiceGeneration>>();
    vi.mocked(createVoiceGeneration).mockReturnValue(create.promise);
    const rendered = await renderLoaded();
    const { result, invalidate } = rendered;
    typeAndSubmit(result);
    await waitFor(() => expect(form(result).canSubmit).toBe(false));
    await switchToProject2(rendered);

    await act(async () =>
      create.reject(new ApiError(400, 'x', { detail: '声「jvnv-F1-jp」が見つかりません' })),
    );

    expect(form(result).sendError).toBeNull();
    expect(invalidatedKeys(invalidate)).toContainEqual(voiceQueryKeys.voices(1));
    expect(invalidatedKeys(invalidate)).not.toContainEqual(voiceQueryKeys.voices(2));
  });
});
