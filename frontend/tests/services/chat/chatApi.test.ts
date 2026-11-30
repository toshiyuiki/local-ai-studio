import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import {
  createConversation,
  deleteConversation,
  fetchConversation,
  fetchConversations,
  openMessageStream,
  toChatStreamLine,
  updateConversationTitle,
} from '../../../src/services/chat/chatApi';
import type { ChatStreamLine } from '../../../src/services/chat/types';
import { StreamLineFormatError } from '../../../src/services/conversation/ndjson';
import { byteStream, chatMessage, conversation } from '../../helpers/chatStream';

/** fetch を差し替える */
function stubFetch(response: () => Response) {
  const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(response()));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** fetch に渡したメソッドと本文 */
function sent(fetchMock: ReturnType<typeof stubFetch>) {
  const [url, init] = fetchMock.mock.calls[0];
  return { url, method: init?.method ?? 'GET', body: init?.body };
}

describe('会話の API', () => {
  it('一覧・作成・取得・タイトルの変更・削除のパスとメソッド', async () => {
    const fetchMock = stubFetch(() => Response.json([conversation(10)]));
    await fetchConversations(1);
    expect(sent(fetchMock)).toEqual({
      url: '/api/projects/1/conversations',
      method: 'GET',
      body: undefined,
    });

    const createMock = stubFetch(() => Response.json(conversation(10), { status: 201 }));
    await expect(createConversation(1)).resolves.toEqual(conversation(10));
    expect(sent(createMock)).toEqual({
      url: '/api/projects/1/conversations',
      method: 'POST',
      body: '{}',
    });

    const detailMock = stubFetch(() => Response.json({ ...conversation(10), messages: [] }));
    await fetchConversation(1, 10);
    expect(sent(detailMock).url).toBe('/api/projects/1/conversations/10');

    const patchMock = stubFetch(() => Response.json(conversation(10, '新しい名前')));
    await updateConversationTitle(1, 10, '新しい名前');
    expect(sent(patchMock)).toEqual({
      url: '/api/projects/1/conversations/10',
      method: 'PATCH',
      body: JSON.stringify({ title: '新しい名前' }),
    });

    const deleteMock = stubFetch(() => new Response(null, { status: 204 }));
    await expect(deleteConversation(1, 10)).resolves.toBeUndefined();
    expect(sent(deleteMock).method).toBe('DELETE');
  });
});

describe('openMessageStream', () => {
  it('メッセージを送り、届いた行を型に分けて1行ずつ返す', async () => {
    const lines: ChatStreamLine[] = [
      {
        type: 'start',
        conversation: conversation(10, 'こんにちは'),
        user_message: chatMessage(1, 'user', 'こんにちは'),
      },
      { type: 'delta', content: 'やあ' },
      { type: 'done', assistant_message: chatMessage(2, 'assistant', 'やあ') },
    ];
    const text = lines.map((line) => JSON.stringify(line)).join('\n');
    const fetchMock = stubFetch(
      () =>
        new Response(byteStream([text.slice(0, 20), text.slice(20)]), {
          headers: { 'Content-Type': 'application/x-ndjson' },
        }),
    );
    const controller = new AbortController();

    const stream = await openMessageStream(
      1,
      10,
      { content: 'こんにちは', model: 'qwen2.5:0.5b' },
      controller.signal,
    );
    const received: ChatStreamLine[] = [];
    for await (const line of stream) received.push(line);

    expect(received).toEqual(lines);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/projects/1/conversations/10/messages');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ content: 'こんにちは', model: 'qwen2.5:0.5b' }));
    expect(init?.signal).toBe(controller.signal);
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('ストリーミングが始まる前のエラーは ApiError', async () => {
    stubFetch(() =>
      Response.json({ detail: '応答を作成中です。終わってから送ってください' }, { status: 409 }),
    );

    const error = await openMessageStream(
      1,
      10,
      { content: 'x', model: 'm' },
      new AbortController().signal,
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).detail).toBe('応答を作成中です。終わってから送ってください');
  });
});

describe('toChatStreamLine', () => {
  it('type が start・delta・done・error ならそのまま返す', () => {
    expect(toChatStreamLine({ type: 'delta', content: 'a' })).toEqual({
      type: 'delta',
      content: 'a',
    });
  });

  it.each([null, 'text', {}, { type: 'unknown' }, { type: 1 }])(
    '想定と違う形（%j）は StreamLineFormatError',
    (value) => {
      expect(() => toChatStreamLine(value)).toThrow(StreamLineFormatError);
    },
  );
});
