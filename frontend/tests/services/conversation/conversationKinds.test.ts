import { describe, expect, it } from 'vitest';
import {
  CHAT_CONVERSATIONS,
  RAG_CONVERSATIONS,
  conversationKindApi,
} from '../../../src/services/conversation/conversationKinds';
import { conversation } from '../../helpers/chatStream';
import { ragConversation } from '../../helpers/ragStream';

describe('conversationKinds', () => {
  it('種類ごとに、画面のアドレス・問い合わせのキー・根拠の表示が分かれる', () => {
    expect(conversationKindApi('chat')).toBe(CHAT_CONVERSATIONS);
    expect(conversationKindApi('rag')).toBe(RAG_CONVERSATIONS);

    expect(CHAT_CONVERSATIONS.path(1)).toBe('/projects/1/chat');
    expect(RAG_CONVERSATIONS.path(1)).toBe('/projects/1/rag');
    expect(RAG_CONVERSATIONS.path(1, 20)).toBe('/projects/1/rag/20');

    expect(CHAT_CONVERSATIONS.queryKeys.conversations(1)).toEqual(['chat', 1, 'conversations']);
    expect(RAG_CONVERSATIONS.queryKeys.conversations(1)).toEqual(['rag', 1, 'conversations']);
    expect(RAG_CONVERSATIONS.queryKeys.conversation(1, 20)).toEqual(['rag', 1, 'conversation', 20]);

    expect(CHAT_CONVERSATIONS.showSources).toBe(false);
    expect(RAG_CONVERSATIONS.showSources).toBe(true);
  });

  it('一覧の名前の下の文言は、RAG だけナレッジの名前', () => {
    expect(CHAT_CONVERSATIONS.describe(conversation(10))).toBeNull();
    expect(RAG_CONVERSATIONS.describe(ragConversation(20, null, { id: 2, name: '就業規則' }))).toBe(
      '就業規則',
    );
  });

  it('作った直後の会話の内容は、メッセージなし', () => {
    expect(RAG_CONVERSATIONS.emptyDetail(ragConversation(20))).toEqual({
      ...ragConversation(20),
      messages: [],
    });
  });
});
