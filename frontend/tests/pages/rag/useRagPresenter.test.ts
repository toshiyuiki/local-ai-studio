import { act, renderHook, waitFor } from '@testing-library/react';
import { useLocation, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useProjectOutletContext } from '../../../src/layouts/ProjectLayout/projectOutletContext';
import { useRagPresenter } from '../../../src/pages/rag/useRagPresenter';
import type { ProjectResponse } from '../../../src/services/projects/types';
import {
  createRagConversation,
  fetchRagConversation,
  openRagMessageStream,
} from '../../../src/services/rag/ragApi';
import type { RagStreamLine } from '../../../src/services/rag/types';
import { createLineChannel } from '../../helpers/chatStream';
import { createTestQueryClient, createWrapper } from '../../helpers/queryClient';
import { ragConversation, ragDetail, ragMessage, source } from '../../helpers/ragStream';

vi.mock('../../../src/layouts/ProjectLayout/projectOutletContext', () => ({
  useProjectOutletContext: vi.fn(),
}));
vi.mock('../../../src/services/rag/ragApi', () => ({
  createRagConversation: vi.fn(),
  deleteRagConversation: vi.fn(),
  fetchRagConversation: vi.fn(),
  openRagMessageStream: vi.fn(),
}));

const PROJECT: ProjectResponse = {
  id: 1,
  name: 'Aプロジェクト',
  description: '',
  features: {
    chat: false,
    image: false,
    rag: true,
    image_search: false,
    model3d: false,
    sound: false,
    voice: false,
  },
  llm_models: ['gemma3:270m', 'qwen2.5:0.5b'],
  knowledge_bases: [
    { id: 3, name: '社内規程', description: '' },
    { id: 1, name: '製品マニュアル', description: '' },
  ],
  image_models: [],
  loras: [],
  image_libraries: [],
};

/** ProjectLayout が渡すプロジェクトを決める */
function withProject(overrides: Partial<ProjectResponse> = {}) {
  vi.mocked(useProjectOutletContext).mockReturnValue({ project: { ...PROJECT, ...overrides } });
}

/** RAG チャットの画面として Presenter を動かす */
function renderPresenter(path: string) {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const { result } = renderHook(
    () => ({ presenter: useRagPresenter(), location: useLocation(), navigate: useNavigate() }),
    {
      wrapper: createWrapper(
        { pattern: '/projects/:projectId/rag/:conversationId?', path },
        queryClient,
      ),
    },
  );
  return { result, invalidate };
}

type Result = ReturnType<typeof renderPresenter>['result'];

function viewProps(result: Result) {
  return result.current.presenter.viewProps;
}

/** openRagMessageStream の偽物を、テストから1行ずつ送れるストリーミングにする */
function stubStream() {
  const channel = createLineChannel<RagStreamLine>();
  vi.mocked(openRagMessageStream).mockImplementation(async (_p, _c, _r, signal) =>
    channel.iterate(signal),
  );
  return channel;
}

/** 入力して送信する */
function typeAndSend(result: Result, content = '締め日は？') {
  act(() => viewProps(result).composer?.onInputChange(content));
  act(() => viewProps(result).composer?.onSubmit());
}

describe('useRagPresenter', () => {
  beforeEach(() => {
    vi.mocked(createRagConversation).mockReset();
    vi.mocked(fetchRagConversation).mockReset();
    vi.mocked(openRagMessageStream).mockReset();
    withProject();
  });

  it('新しい会話では、見出しは「RAG」で、ナレッジの選択欄（最初の値は先頭）を出す', () => {
    const { result } = renderPresenter('/projects/1/rag');

    expect(viewProps(result).newConversationTitle).toBe('RAG');
    expect(viewProps(result).header).toBeNull();
    expect(viewProps(result).subtitle).toBeNull();
    expect(viewProps(result).composer?.knowledgeBase).toEqual({
      options: [
        { value: '3', label: '社内規程' },
        { value: '1', label: '製品マニュアル' },
      ],
      value: '3',
      onChange: expect.any(Function),
    });
  });

  it('選んだナレッジで会話を作り、アドレスを置き換え、根拠を受け取ったら表示する', async () => {
    vi.mocked(createRagConversation).mockResolvedValue(
      ragConversation(20, null, { id: 1, name: '製品マニュアル' }),
    );
    vi.mocked(fetchRagConversation).mockResolvedValue(ragDetail(20));
    const channel = stubStream();
    const { result } = renderPresenter('/projects/1/rag');

    act(() => viewProps(result).composer?.knowledgeBase?.onChange('1'));
    expect(viewProps(result).composer?.knowledgeBase?.value).toBe('1');
    typeAndSend(result);

    await waitFor(() => expect(result.current.location.pathname).toBe('/projects/1/rag/20'));
    expect(createRagConversation).toHaveBeenCalledWith(1, 1);
    await waitFor(() =>
      expect(openRagMessageStream).toHaveBeenCalledWith(
        1,
        20,
        { content: '締め日は？', model: 'gemma3:270m' },
        expect.any(AbortSignal),
      ),
    );

    act(() =>
      channel.push({
        type: 'start',
        conversation: ragConversation(20, '締め日は？'),
        user_message: ragMessage(1, 'user', '締め日は？'),
      }),
    );
    // sources の行が届くまでは「文書を探しています…」
    await waitFor(() =>
      expect(viewProps(result).messages.at(-1)?.sources).toEqual({
        kind: 'searching',
        message: '文書を探しています…',
      }),
    );

    act(() => channel.push({ type: 'sources', sources: [source(1)] }));
    await waitFor(() =>
      expect(viewProps(result).messages.at(-1)?.sources).toEqual(
        expect.objectContaining({ kind: 'list', summary: '参考にした文書（1件）' }),
      ),
    );
    // 会話を開いたので、ナレッジの選択欄は出さず、「ナレッジ：○○」を出す
    expect(viewProps(result).composer?.knowledgeBase).toBeNull();
    expect(viewProps(result).subtitle).toBe('ナレッジ：社内規程');

    vi.mocked(fetchRagConversation).mockResolvedValue(
      ragDetail(20, {
        messages: [
          ragMessage(1, 'user', '締め日は？'),
          ragMessage(2, 'assistant', '25日です', { sources: [source(1)] }),
        ],
      }),
    );
    act(() => {
      channel.push({
        type: 'done',
        assistant_message: ragMessage(2, 'assistant', '25日です', { sources: [source(1)] }),
      });
      channel.end();
    });
    await waitFor(() => expect(viewProps(result).composer?.generating).toBe(false));
    expect(viewProps(result).messages.map((item) => item.key)).toEqual(['message-1', 'message-2']);
  });

  it('使えるナレッジがないときは、新しい会話で送れず、その旨を出す', () => {
    withProject({ knowledge_bases: [] });
    const { result } = renderPresenter('/projects/1/rag');

    expect(viewProps(result).composer).toBeNull();
    expect(viewProps(result).composerUnavailableMessage).toBe(
      'このプロジェクトで使えるナレッジがありません。管理者に設定を依頼してください',
    );
  });

  it('使える LLM がないときは、LLM の文言を先に出す', () => {
    withProject({ llm_models: [], knowledge_bases: [] });
    const { result } = renderPresenter('/projects/1/rag');

    expect(viewProps(result).composerUnavailableMessage).toBe(
      'このプロジェクトで使える LLM がありません。管理者に設定を依頼してください',
    );
  });

  it('開いている会話のナレッジが使えなくなったら、送れず、新しい会話を促す（過去の会話は見られる）', async () => {
    withProject({ knowledge_bases: [{ id: 3, name: '社内規程', description: '' }] });
    vi.mocked(fetchRagConversation).mockResolvedValue({
      ...ragDetail(20, { messages: [ragMessage(1, 'user', '質問')] }),
      knowledge_base: { id: 9, name: '旧ナレッジ' },
    });
    const { result } = renderPresenter('/projects/1/rag/20');

    await waitFor(() => expect(viewProps(result).status).toBeNull());
    expect(viewProps(result).subtitle).toBe('ナレッジ：旧ナレッジ');
    expect(viewProps(result).messages).toHaveLength(1);
    expect(viewProps(result).composer).toBeNull();
    expect(viewProps(result).composerUnavailableMessage).toBe(
      'この会話のナレッジは使えなくなりました。新しい会話を始めてください',
    );
  });

  it('送信の 400（ナレッジが使えない）は、API のメッセージを出してプロジェクトを取り直し、入力を戻す', async () => {
    vi.mocked(fetchRagConversation).mockResolvedValue(ragDetail(20));
    vi.mocked(openRagMessageStream).mockRejectedValue(
      new ApiError(400, 'x', { detail: 'このナレッジはこのプロジェクトでは使えません' }),
    );
    const { result, invalidate } = renderPresenter('/projects/1/rag/20');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    typeAndSend(result);

    await waitFor(() =>
      expect(viewProps(result).composer?.sendError).toBe(
        'このナレッジはこのプロジェクトでは使えません',
      ),
    );
    expect(viewProps(result).composer?.input).toBe('締め日は？');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['projects', 1] });
  });

  it('送信の 403（RAG が無効）は、プロジェクトを取り直す', async () => {
    vi.mocked(fetchRagConversation).mockResolvedValue(ragDetail(20));
    vi.mocked(openRagMessageStream).mockRejectedValue(
      new ApiError(403, 'x', { detail: 'この機能はこのプロジェクトでは使えません' }),
    );
    const { result, invalidate } = renderPresenter('/projects/1/rag/20');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    typeAndSend(result);

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['projects', 1] }));
  });

  it('ほかの会話へ移ったら、選んだナレッジを捨てる', async () => {
    vi.mocked(fetchRagConversation).mockResolvedValue(ragDetail(20));
    const { result } = renderPresenter('/projects/1/rag');
    act(() => viewProps(result).composer?.knowledgeBase?.onChange('1'));
    expect(viewProps(result).composer?.knowledgeBase?.value).toBe('1');

    // 会話を開いてから、新しい会話へ戻る（サイドバーのリンクと同じ）
    act(() => result.current.navigate('/projects/1/rag/20'));
    await waitFor(() => expect(viewProps(result).status).toBeNull());
    expect(viewProps(result).composer?.knowledgeBase).toBeNull();
    act(() => result.current.navigate('/projects/1/rag'));
    await waitFor(() => expect(viewProps(result).composer?.knowledgeBase?.value).toBe('3'));
  });

  it('RAG が無効なプロジェクトでは、「この機能はこのプロジェクトでは使えません」', () => {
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
    const { result } = renderPresenter('/projects/1/rag');

    expect(result.current.presenter.disabledViewProps).toEqual({
      title: 'RAG',
      message: 'この機能はこのプロジェクトでは使えません',
    });
  });

  it('タイトルの変更のダイアログは、RAG の会話として開く', async () => {
    vi.mocked(fetchRagConversation).mockResolvedValue(ragDetail(20));
    const { result } = renderPresenter('/projects/1/rag/20');
    await waitFor(() => expect(viewProps(result).status).toBeNull());

    act(() => viewProps(result).onRename());

    expect(result.current.presenter.renameDialog).toEqual(
      expect.objectContaining({ kind: 'rag', projectId: 1, conversationId: 20 }),
    );
  });
});
