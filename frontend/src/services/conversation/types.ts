// チャットと RAG の会話で共通の型（12_screen_chat.md・13_screen_rag.md の「3.」）。
// チャットの型（services/chat/types.ts）を土台にし、RAG の型（services/rag/types.ts）はこれを満たす
import type { ChatMessage, ChatStreamDelta, Conversation } from '../chat/types';
import type { MessageSource } from '../rag/types';

/** 会話の種類（chat：チャット、rag：RAG チャット） */
export type ConversationKind = 'chat' | 'rag';

/** 会話の情報（チャット・RAG で共通の項目） */
export type ConversationBase = Conversation;

/** メッセージの情報（RAG のメッセージは sources を持つ。チャットのメッセージにはない） */
export type ConversationMessage = ChatMessage & { sources?: readonly MessageSource[] };

/** 会話の情報と、メッセージの一覧（古い順） */
export type ConversationDetailBase = ConversationBase & {
  messages: readonly ConversationMessage[];
};

/** ストリーミングの1行（sources の行は RAG だけ） */
export type ConversationStreamLine<
  C extends ConversationBase = ConversationBase,
  M extends ConversationMessage = ConversationMessage,
> =
  | { type: 'start'; conversation: C; user_message: M }
  | { type: 'sources'; sources: readonly MessageSource[] }
  | ChatStreamDelta
  | { type: 'done'; assistant_message: M }
  | { type: 'error'; detail: string; assistant_message: M };
