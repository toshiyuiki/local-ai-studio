import { describe, expect, it, vi } from 'vitest';
import { StreamLineFormatError } from '../../../src/services/conversation/ndjson';
import {
  createRagConversation,
  deleteRagConversation,
  fetchRagConversation,
  fetchRagConversations,
  openRagMessageStream,
  toRagStreamLine,
  updateRagConversationTitle,
} from '../../../src/services/rag/ragApi';
import type { RagStreamLine } from '../../../src/services/rag/types';
import { byteStream } from '../../helpers/chatStream';
import { ragConversation, ragDetail, ragMessage, source } from '../../helpers/ragStream';

/** fetch を差し替える */
function stubFetch(response: () => Response) {
  const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(response()));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** fetch に渡したパス・メソッド・本文 */
function sent(fetchMock: ReturnType<typeof stubFetch>) {
  const [url, init] = fetchMock.mock.calls[0];
  return { url, method: init?.method ?? 'GET', body: init?.body };
}

describe('RAG の会話の API', () => {
  it('一覧・作成・取得・タイトルの変更・削除のパスとメソッド（/rag/conversations の下）', async () => {
    const listMock = stubFetch(() => Response.json([ragConversation(20)]));
    await expect(fetchRagConversations(1)).resolves.toEqual([ragConversation(20)]);
    expect(sent(listMock)).toEqual({
      url: '/api/projects/1/rag/conversations',
      method: 'GET',
      body: undefined,
    });

    const createMock = stubFetch(() => Response.json(ragConversation(20), { status: 201 }));
    await expect(createRagConversation(1, 3)).resolves.toEqual(ragConversation(20));
    expect(sent(createMock)).toEqual({
      url: '/api/projects/1/rag/conversations',
      method: 'POST',
      body: JSON.stringify({ knowledge_base_id: 3 }),
    });

    const detailMock = stubFetch(() => Response.json(ragDetail(20)));
    await fetchRagConversation(1, 20);
    expect(sent(detailMock).url).toBe('/api/projects/1/rag/conversations/20');

    const patchMock = stubFetch(() => Response.json(ragConversation(20, '新しい名前')));
    await updateRagConversationTitle(1, 20, '新しい名前');
    expect(sent(patchMock)).toEqual({
      url: '/api/projects/1/rag/conversations/20',
      method: 'PATCH',
      body: JSON.stringify({ title: '新しい名前' }),
    });

    const deleteMock = stubFetch(() => new Response(null, { status: 204 }));
    await expect(deleteRagConversation(1, 20)).resolves.toBeUndefined();
    expect(sent(deleteMock)).toEqual({
      url: '/api/projects/1/rag/conversations/20',
      method: 'DELETE',
      body: undefined,
    });
  });
});

describe('openRagMessageStream', () => {
  it('メッセージを送り、届いた行（sources を含む）を1行ずつ返す', async () => {
    const lines: RagStreamLine[] = [
      {
        type: 'start',
        conversation: ragConversation(20, '締め日'),
        user_message: ragMessage(1, 'user', '締め日は？'),
      },
      { type: 'sources', sources: [source(1), source(2, { document_id: null })] },
      { type: 'delta', content: '25日' },
      {
        type: 'done',
        assistant_message: ragMessage(2, 'assistant', '25日', { sources: [source(1)] }),
      },
    ];
    const text = lines.map((line) => JSON.stringify(line)).join('\n');
    const fetchMock = stubFetch(
      () =>
        new Response(byteStream([text.slice(0, 30), text.slice(30)]), {
          headers: { 'Content-Type': 'application/x-ndjson' },
        }),
    );
    const controller = new AbortController();

    const stream = await openRagMessageStream(
      1,
      20,
      { content: '締め日は？', model: 'qwen2.5:0.5b' },
      controller.signal,
    );
    const received: RagStreamLine[] = [];
    for await (const line of stream) received.push(line);

    expect(received).toEqual(lines);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/projects/1/rag/conversations/20/messages');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ content: '締め日は？', model: 'qwen2.5:0.5b' }));
    expect(init?.signal).toBe(controller.signal);
  });
});

describe('toRagStreamLine', () => {
  it('type が start・sources・delta・done・error ならそのまま返す', () => {
    expect(toRagStreamLine({ type: 'sources', sources: [] })).toEqual({
      type: 'sources',
      sources: [],
    });
  });

  it.each([null, {}, { type: 'unknown' }])(
    '想定と違う形（%j）は StreamLineFormatError',
    (value) => {
      expect(() => toRagStreamLine(value)).toThrow(StreamLineFormatError);
    },
  );
});
