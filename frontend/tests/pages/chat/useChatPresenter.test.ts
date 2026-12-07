import { act, renderHook, waitFor } from '@testing-library/react';
import { useLocation, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useProjectOutletContext } from '../../../src/layouts/ProjectLayout/projectOutletContext';
import { useChatPresenter } from '../../../src/pages/chat/useChatPresenter';
import {
  createConversation,
  deleteConversation,
  fetchConversation,
  openMessageStream,
} from '../../../src/services/chat/chatApi';
import type { ConversationDetail } from '../../../src/services/chat/types';
import type { ProjectResponse } from '../../../src/services/projects/types';
import { chatMessage, conversation, createLineChannel } from '../../helpers/chatStream';
import { createTestQueryClient, createWrapper } from '../../helpers/queryClient';

vi.mock('../../../src/layouts/ProjectLayout/projectOutletContext', () => ({
  useProjectOutletContext: vi.fn(),
}));
vi.mock('../../../src/services/chat/chatApi', () => ({
  createConversation: vi.fn(),
  deleteConversation: vi.fn(),
  fetchConversation: vi.fn(),
  openMessageStream: vi.fn(),
}));

const PROJECT: ProjectResponse = {
  id: 1,
  name: 'Aプロジェクト',
  description: '',
  features: {
    chat: true,
    image: false,
    rag: false,
    image_search: false,
    model3d: false,
    sound: false,
    voice: false,
  },
  llm_models: ['gemma3:270m', 'qwen2.5:0.5b'],
  knowledge_bases: [],
  image_models: [],
  loras: [],
  image_libraries: [],
};

/** ProjectLayout が渡すプロジェクトを決める */
function withProject(project: ProjectResponse = PROJECT) {
  vi.mocked(useProjectOutletContext).mockReturnValue({ project });
}

/** 会話の内容 */
function detail(id: number, overrides: Partial<ConversationDetail> = {}): ConversationDetail {
  return { ...conversation(id, '前の会話'), messages: [], ...overrides };
}

/** チャットの画面として Presenter を動かす（アドレスと、画面を移る関数も返す） */
function renderPresenter(path: string) {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const { result, unmount } = renderHook(
    () => ({ presenter: useChatPresenter(), location: useLocation(), navigate: useNavigate() }),
    {
      wrapper: createWrapper(
        { pattern: '/projects/:projectId/chat/:conversationId?', path },
        queryClient,
      ),
    },
  );
  return { result, invalidate, unmount };
}

/** openMessageStream の偽物を、テストから1行ずつ送れるストリーミングにする */
function stubStream() {
  const channel = createLineChannel();
  let signal: AbortSignal | null = null;
  vi.mocked(openMessageStream).mockImplementation(async (_p, _c, _r, s) => {
    signal = s;
    return channel.iterate(s);
  });
  return { channel, signal: () => signal };
}

/** 入力して送信する */
async function typeAndSend(
  result: ReturnType<typeof renderPresenter>['result'],
  content = 'こんにちは',
) {
  act(() => result.current.presenter.viewProps.composer?.onInputChange(content));
  act(() => result.current.presenter.viewProps.composer?.onSubmit());
}

function viewProps(result: ReturnType<typeof renderPresenter>['result']) {
  return result.current.presenter.viewProps;
}

describe('useChatPresenter', () => {
  beforeEach(() => {
    vi.mocked(createConversation).mockReset();
    vi.mocked(deleteConversation).mockReset();
    vi.mocked(fetchConversation).mockReset();
    vi.mocked(openMessageStream).mockReset();
    withProject();
  });

  it('新しい会話では、タイトルと操作を出さず、始め方の文言を出す。モデルは一覧の先頭', () => {
    const { result } = renderPresenter('/projects/1/chat');

    expect(viewProps(result).status).toBeNull();
    expect(viewProps(result).header).toBeNull();
    expect(viewProps(result).emptyMessage).toBe('メッセージを入力して会話を始めましょう');
    expect(viewProps(result).composer?.model).toBe('gemma3:270m');
    expect(viewProps(result).composer?.canSend).toBe(false);
    expect(fetchConversation).not.toHaveBeenCalled();
  });

  it('新しい会話で先頭以外のモデルを選んで送っても、アドレスを置き換えたあとも選んだモデルのまま。始まる前に失敗したら、入力とモデルが残る', async () => {
    vi.mocked(createConversation).mockResolvedValue(conversation(10));
    vi.mocked(fetchConversation).mockResolvedValue({ ...conversation(10), messages: [] });
    // 会話を作ったあとに、アドレスの置き換えを待ってから送信を失敗させる
    let rejectOpen: (error: unknown) => void = () => {};
    vi.mocked(openMessageStream).mockImplementation(
      () => new Promise((_resolve, reject) => (rejectOpen = reject)),
    );
    const { result } = renderPresenter('/projects/1/chat');
    // 描画のたびのモデルと、作成中の表示を記録する（途中で先頭のモデルに戻らないこと）
    const seen: { model: string | undefined; generating: boolean | undefined }[] = [];

    act(() => result.current.presenter.viewProps.composer?.onModelChange('qwen2.5:0.5b'));
    await typeAndSend(result);
    await waitFor(() => expect(result.current.location.pathname).toBe('/projects/1/chat/10'));
    await waitFor(() => expect(openMessageStream).toHaveBeenCalled());
    seen.push({
      model: viewProps(result).composer?.model,
      generating: viewProps(result).composer?.generating,
    });

    expect(vi.mocked(openMessageStream).mock.calls[0][2]).toEqual({
      content: 'こんにちは',
      model: 'qwen2.5:0.5b',
    });
    expect(seen).toEqual([{ model: 'qwen2.5:0.5b', generating: true }]);

    act(() => rejectOpen(new ApiError(500, 'x')));

    await waitFor(() => expect(viewProps(result).composer?.input).toBe('こんにちは'));
    expect(viewProps(result).composer?.model).toBe('qwen2.5:0.5b');
  });

  it('新しい会話で送ると、会話を作ってアドレスを置き換え、応答を少しずつ表示し、done で取り直す', async () => {
    vi.mocked(createConversation).mockResolvedValue(conversation(10));
    vi.mocked(fetchConversation).mockResolvedValue({ ...conversation(10), messages: [] });
    const { channel } = stubStream();
    const { result, invalidate } = renderPresenter('/projects/1/chat');

    await typeAndSend(result);

    // 会話を作り、アドレスを置き換える（状態は作り直さない）
    await waitFor(() => expect(result.current.location.pathname).toBe('/projects/1/chat/10'));
    expect(createConversation).toHaveBeenCalledWith(1);
    await waitFor(() =>
      expect(openMessageStream).toHaveBeenCalledWith(
        1,
        10,
        { content: 'こんにちは', model: 'gemma3:270m' },
        expect.any(AbortSignal),
      ),
    );
    expect(viewProps(result).composer?.input).toBe('');
    expect(viewProps(result).composer?.generating).toBe(true);
    expect(viewProps(result).header).toEqual({ title: '新しい会話', actionsEnabled: false });

    // start：ユーザーのメッセージと「応答を待っています…」
    const userMessage = chatMessage(1, 'user', 'こんにちは', { model: 'gemma3:270m' });
    act(() =>
      channel.push({
        type: 'start',
        conversation: conversation(10, 'こんにちは'),
        user_message: userMessage,
      }),
    );
    await waitFor(() => expect(viewProps(result).messages).toHaveLength(2));
    expect(viewProps(result).messages[1]).toEqual(
      expect.objectContaining({ role: 'assistant', model: 'gemma3:270m', waiting: true }),
    );
    expect(viewProps(result).header?.title).toBe('こんにちは');

    // delta：文字を足していく
    act(() => channel.push({ type: 'delta', content: 'やあ' }));
    await waitFor(() => expect(viewProps(result).messages[1].content).toBe('やあ'));
    act(() => channel.push({ type: 'delta', content: '、元気？' }));
    await waitFor(() => expect(viewProps(result).messages[1].content).toBe('やあ、元気？'));

    // done：会話の一覧と内容を取り直し、作成中の表示を終える
    const assistantMessage = chatMessage(2, 'assistant', 'やあ、元気？', { model: 'gemma3:270m' });
    vi.mocked(fetchConversation).mockResolvedValue({
      ...conversation(10, 'こんにちは'),
      messages: [userMessage, assistantMessage],
    });
    act(() => {
      channel.push({ type: 'done', assistant_message: assistantMessage });
      channel.end();
    });

    await waitFor(() => expect(viewProps(result).composer?.generating).toBe(false));
    await waitFor(() => expect(viewProps(result).header?.actionsEnabled).toBe(true));
    expect(fetchConversation).toHaveBeenCalledWith(1, 10);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['chat', 1, 'conversations'] });
    expect(viewProps(result).messages.map((m) => m.content)).toEqual([
      'こんにちは',
      'やあ、元気？',
    ]);
    expect(viewProps(result).streamNotice).toBeNull();
  });

  it('error の行で終わったら、応答の下に API のメッセージを出す', async () => {
    vi.mocked(fetchConversation).mockResolvedValue(detail(10));
    const { channel } = stubStream();
    const { result } = renderPresenter('/projects/1/chat/10');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    await typeAndSend(result);
    await waitFor(() => expect(openMessageStream).toHaveBeenCalled());
    act(() => {
      channel.push({
        type: 'start',
        conversation: conversation(10, '前の会話'),
        user_message: chatMessage(1, 'user', 'こんにちは'),
      });
      channel.push({
        type: 'error',
        detail: 'Ollama に接続できません',
        assistant_message: chatMessage(2, 'assistant', '', { status: 'error' }),
      });
      channel.end();
    });

    await waitFor(() => expect(viewProps(result).streamNotice).toBe('Ollama に接続できません'));
    await waitFor(() => expect(viewProps(result).composer?.generating).toBe(false));
  });

  it('停止すると通信を切り、作成中の表示を終えて、会話を取り直す', async () => {
    vi.mocked(fetchConversation).mockResolvedValue(detail(10));
    const { channel, signal } = stubStream();
    const { result } = renderPresenter('/projects/1/chat/10');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    await typeAndSend(result);
    await waitFor(() => expect(openMessageStream).toHaveBeenCalled());
    act(() => {
      channel.push({
        type: 'start',
        conversation: conversation(10, '前の会話'),
        user_message: chatMessage(1, 'user', 'こんにちは'),
      });
      channel.push({ type: 'delta', content: '途中' });
    });
    await waitFor(() => expect(viewProps(result).messages[1]?.content).toBe('途中'));
    const fetchCount = vi.mocked(fetchConversation).mock.calls.length;

    act(() => viewProps(result).composer?.onStop());

    expect(signal()?.aborted).toBe(true);
    await waitFor(() => expect(viewProps(result).composer?.generating).toBe(false));
    expect(vi.mocked(fetchConversation).mock.calls.length).toBeGreaterThan(fetchCount);
    expect(viewProps(result).streamNotice).toBeNull();
    // 応答が始まったあとの停止では、入力を戻さない
    expect(viewProps(result).composer?.input).toBe('');
  });

  it('応答の作成中に、ほかの会話へ移ったら通信を切る', async () => {
    vi.mocked(fetchConversation).mockResolvedValue(detail(10));
    const { signal } = stubStream();
    const { result } = renderPresenter('/projects/1/chat/10');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    await typeAndSend(result);
    await waitFor(() => expect(openMessageStream).toHaveBeenCalled());

    act(() => {
      void result.current.navigate('/projects/1/chat/11');
    });

    await waitFor(() => expect(signal()?.aborted).toBe(true));
    // 切った送信の後処理（catch）が終わるまで待つ。停止（stop）と違い、移ったとき（leave）は入力を戻さない
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // 移った先の入力欄には、前の入力を戻さない
    expect(viewProps(result).composer?.input).toBe('');
  });

  it('応答の作成中に画面がなくなったら（プロジェクトの切り替えで作り直されたときなど）、通信を切る', async () => {
    vi.mocked(fetchConversation).mockResolvedValue(detail(10));
    const { signal } = stubStream();
    const { result, unmount } = renderPresenter('/projects/1/chat/10');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    await typeAndSend(result);
    await waitFor(() => expect(openMessageStream).toHaveBeenCalled());
    expect(signal()?.aborted).toBe(false);

    unmount();

    expect(signal()?.aborted).toBe(true);
  });

  it('ストリーミングの途中で通信が切れたら「応答の受信が途切れました」と出し、会話を取り直す', async () => {
    vi.mocked(fetchConversation).mockResolvedValue(detail(10));
    const { channel } = stubStream();
    const { result } = renderPresenter('/projects/1/chat/10');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    await typeAndSend(result);
    await waitFor(() => expect(openMessageStream).toHaveBeenCalled());
    act(() => {
      channel.push({ type: 'delta', content: 'a' });
      channel.fail(new TypeError('network error'));
    });

    await waitFor(() => expect(viewProps(result).streamNotice).toBe('応答の受信が途切れました'));
    await waitFor(() => expect(viewProps(result).composer?.generating).toBe(false));
  });

  it('done・error の行がないまま終わったときも「応答の受信が途切れました」', async () => {
    vi.mocked(fetchConversation).mockResolvedValue(detail(10));
    const { channel } = stubStream();
    const { result } = renderPresenter('/projects/1/chat/10');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    await typeAndSend(result);
    await waitFor(() => expect(openMessageStream).toHaveBeenCalled());
    act(() => channel.end());

    await waitFor(() => expect(viewProps(result).streamNotice).toBe('応答の受信が途切れました'));
  });

  it.each([
    [
      400,
      'このモデルはこのプロジェクトでは使えません',
      'このモデルはこのプロジェクトでは使えません',
      true,
    ],
    [
      409,
      '応答を作成中です。終わってから送ってください',
      '応答を作成中です。終わってから送ってください',
      false,
    ],
    [500, undefined, '送信できませんでした（500）', false],
  ])(
    '送信のエラー（%i）では、入力欄の上にメッセージを出し、入力を戻す',
    async (status, detailText, message, refetchProject) => {
      vi.mocked(fetchConversation).mockResolvedValue(detail(10));
      vi.mocked(openMessageStream).mockRejectedValue(
        new ApiError(status, 'x', detailText ? { detail: detailText } : undefined),
      );
      const { result, invalidate } = renderPresenter('/projects/1/chat/10');
      await waitFor(() => expect(viewProps(result).status).toBeNull());

      await typeAndSend(result, '送る内容');

      await waitFor(() => expect(viewProps(result).composer?.sendError).toBe(message));
      expect(viewProps(result).composer?.input).toBe('送る内容');
      await waitFor(() => expect(viewProps(result).composer?.generating).toBe(false));
      const projectRefetched = invalidate.mock.calls.some(
        ([filters]) => JSON.stringify(filters?.queryKey) === JSON.stringify(['projects', 1]),
      );
      expect(projectRefetched).toBe(refetchProject);
    },
  );

  it('通信のエラーで送れなかったときは「送信できませんでした（サーバーに接続できませんでした）」', async () => {
    vi.mocked(createConversation).mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderPresenter('/projects/1/chat');

    await typeAndSend(result, '送る内容');

    await waitFor(() =>
      expect(viewProps(result).composer?.sendError).toBe(
        '送信できませんでした（サーバーに接続できませんでした）',
      ),
    );
    expect(viewProps(result).composer?.input).toBe('送る内容');
    expect(result.current.location.pathname).toBe('/projects/1/chat');
  });

  it('送信が 404 なら「会話が見つかりません」の表示に変える', async () => {
    vi.mocked(fetchConversation).mockResolvedValue(detail(10));
    vi.mocked(openMessageStream).mockRejectedValue(new ApiError(404, 'x'));
    const { result } = renderPresenter('/projects/1/chat/10');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    await typeAndSend(result);

    await waitFor(() => expect(viewProps(result).status).toEqual({ kind: 'notFound' }));
  });

  it('会話の ID が数字でない・404 のときは「会話が見つかりません」', async () => {
    const invalid = renderPresenter('/projects/1/chat/abc');
    expect(viewProps(invalid.result).status).toEqual({ kind: 'notFound' });
    expect(fetchConversation).not.toHaveBeenCalled();

    vi.mocked(fetchConversation).mockRejectedValue(new ApiError(404, 'x'));
    const missing = renderPresenter('/projects/1/chat/99');
    expect(viewProps(missing.result).status).toEqual({ kind: 'loading' });
    await waitFor(() => expect(viewProps(missing.result).status).toEqual({ kind: 'notFound' }));
  });

  it('会話を読み込めないときはエラーの文言、403 ならプロジェクトを取り直す', async () => {
    vi.mocked(fetchConversation).mockRejectedValue(new ApiError(403, 'x'));
    const { result, invalidate } = renderPresenter('/projects/1/chat/10');

    await waitFor(() =>
      expect(viewProps(result).status).toEqual({
        kind: 'error',
        message: '会話を読み込めませんでした（403）',
      }),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['projects', 1] });
  });

  it('モデルの最初の値は、この会話で最後に使ったモデル（許可されていれば）', async () => {
    vi.mocked(fetchConversation).mockResolvedValue(
      detail(10, {
        messages: [
          chatMessage(1, 'user', 'a', { model: 'qwen2.5:0.5b' }),
          chatMessage(2, 'assistant', 'b', { model: 'qwen2.5:0.5b' }),
        ],
      }),
    );
    const { result } = renderPresenter('/projects/1/chat/10');

    await waitFor(() => expect(viewProps(result).composer?.model).toBe('qwen2.5:0.5b'));
    act(() => viewProps(result).composer?.onModelChange('gemma3:270m'));
    expect(viewProps(result).composer?.model).toBe('gemma3:270m');
    expect(viewProps(result).header).toEqual({ title: '前の会話', actionsEnabled: true });
  });

  it('使える LLM がないときは、入力欄を出さない（過去の会話は見られる）', async () => {
    withProject({ ...PROJECT, llm_models: [] });
    vi.mocked(fetchConversation).mockResolvedValue(
      detail(10, { messages: [chatMessage(1, 'user', 'a')] }),
    );
    const { result } = renderPresenter('/projects/1/chat/10');

    await waitFor(() => expect(viewProps(result).messages).toHaveLength(1));
    expect(viewProps(result).composer).toBeNull();
    expect(viewProps(result).composerUnavailableMessage).toBe(
      'このプロジェクトで使える LLM がありません。管理者に設定を依頼してください',
    );
  });

  it('10000 文字を超えたら、入力欄の近くにエラーを出して送れなくする', () => {
    const { result } = renderPresenter('/projects/1/chat');

    act(() => viewProps(result).composer?.onInputChange('a'.repeat(10001)));

    expect(viewProps(result).composer?.inputError).toBe('10000 文字以内で入力してください');
    expect(viewProps(result).composer?.canSend).toBe(false);
  });

  it('チャットが無効なプロジェクトでは、無効の表示を渡し、会話を取得しない', () => {
    withProject({
      ...PROJECT,
      features: {
        chat: false,
        image: true,
        rag: false,
        image_search: false,
        model3d: false,
        sound: false,
        voice: false,
      },
    });

    const { result } = renderPresenter('/projects/1/chat/10');

    expect(result.current.presenter.disabledViewProps).toEqual({
      title: 'チャット',
      message: 'この機能はこのプロジェクトでは使えません',
    });
    expect(fetchConversation).not.toHaveBeenCalled();
  });

  it('削除：確認のダイアログを出し、削除したら新しい会話へ移る', async () => {
    vi.mocked(fetchConversation).mockResolvedValue(detail(10));
    vi.mocked(deleteConversation).mockResolvedValue(undefined);
    const { result, invalidate } = renderPresenter('/projects/1/chat/10');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    act(() => viewProps(result).onDelete());
    expect(viewProps(result).deleteConfirm).toEqual({
      message: '「前の会話」を削除します。元に戻すことはできません',
      busy: false,
    });
    act(() => viewProps(result).onDeleteConfirm());

    await waitFor(() => expect(result.current.location.pathname).toBe('/projects/1/chat'));
    expect(deleteConversation).toHaveBeenCalledWith(1, 10);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['chat', 1, 'conversations'] });
    expect(viewProps(result).deleteConfirm).toBeNull();
  });

  it('削除に失敗したら、メインの上にメッセージを出す', async () => {
    vi.mocked(fetchConversation).mockResolvedValue(detail(10));
    vi.mocked(deleteConversation).mockRejectedValue(new ApiError(500, 'x'));
    const { result } = renderPresenter('/projects/1/chat/10');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    act(() => viewProps(result).onDelete());
    act(() => viewProps(result).onDeleteConfirm());

    await waitFor(() => expect(viewProps(result).pageError).toBe('削除できませんでした（500）'));
    expect(viewProps(result).deleteConfirm).toBeNull();
  });

  it('「名前を変更」でダイアログを開く（今のタイトルを渡す）', async () => {
    vi.mocked(fetchConversation).mockResolvedValue(detail(10));
    const { result } = renderPresenter('/projects/1/chat/10');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    act(() => viewProps(result).onRename());

    expect(result.current.presenter.renameDialog).toEqual(
      expect.objectContaining({ projectId: 1, conversationId: 10, initialTitle: '前の会話' }),
    );
    act(() => result.current.presenter.renameDialog?.onClose());
    expect(result.current.presenter.renameDialog).toBeNull();
  });
});
