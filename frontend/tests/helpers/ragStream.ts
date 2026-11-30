import type {
  MessageSource,
  RagConversation,
  RagConversationDetail,
  RagMessage,
} from '../../src/services/rag/types';

// RAG チャットのテストで使うデータ

const CREATED_AT = '2026-11-19T10:00:00Z';

/** RAG の会話の情報 */
export function ragConversation(
  id: number,
  title: string | null = null,
  knowledgeBase: { id: number; name: string } = { id: 1, name: '社内規程' },
): RagConversation {
  return {
    id,
    title,
    knowledge_base: knowledgeBase,
    created_at: CREATED_AT,
    updated_at: CREATED_AT,
  };
}

/** RAG の会話の内容 */
export function ragDetail(
  id: number,
  overrides: Partial<RagConversationDetail> = {},
): RagConversationDetail {
  return { ...ragConversation(id, '経費精算'), messages: [], ...overrides };
}

/** 根拠 */
export function source(rank: number, overrides: Partial<MessageSource> = {}): MessageSource {
  return {
    rank,
    document_id: 5,
    document_name: '経費精算.md',
    chunk_index: rank,
    content: `チャンク${rank}`,
    ...overrides,
  };
}

/** RAG のメッセージの情報 */
export function ragMessage(
  id: number,
  role: RagMessage['role'],
  content: string,
  overrides: Partial<RagMessage> = {},
): RagMessage {
  return {
    id,
    role,
    content,
    model: 'qwen2.5:0.5b',
    status: 'completed',
    created_at: CREATED_AT,
    sources: [],
    ...overrides,
  };
}
