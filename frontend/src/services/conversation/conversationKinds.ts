import {
  createConversation,
  deleteConversation,
  fetchConversation,
  fetchConversations,
  openMessageStream,
  updateConversationTitle,
} from '../chat/chatApi';
import { chatPath } from '../chat/paths';
import { chatQueryKeys } from '../chat/queryKeys';
import type { ChatMessageCreateRequest, Conversation, ConversationDetail } from '../chat/types';
import type { FeatureKey } from '../projects/types';
import {
  createRagConversation,
  deleteRagConversation,
  fetchRagConversation,
  fetchRagConversations,
  openRagMessageStream,
  updateRagConversationTitle,
} from '../rag/ragApi';
import { ragPath } from '../rag/paths';
import { ragQueryKeys } from '../rag/queryKeys';
import type { RagConversation, RagConversationDetail } from '../rag/types';
import type {
  ConversationBase,
  ConversationDetailBase,
  ConversationKind,
  ConversationStreamLine,
} from './types';

// 会話の種類（チャット・RAG）ごとの API・問い合わせのキー・画面のアドレス。
// 会話の画面・会話の一覧（右のカラム）・タイトルの変更は、種類をこれで切り替えて共通に使う。
// （関数は呼ぶときに読む形にする。テストで API のモジュールの一部の関数だけを差し替えても動くように）

/**
 * 会話の種類ごとの処理
 * @typeParam C 会話の情報
 * @typeParam D 会話の情報と、メッセージの一覧
 * @typeParam I 会話を作るときに選ぶ値（チャットは null、RAG はナレッジの ID）
 */
export type ConversationKindApi<
  C extends ConversationBase = ConversationBase,
  D extends ConversationDetailBase = ConversationDetailBase,
  I = unknown,
> = {
  /** 会話の種類 */
  kind: ConversationKind;
  /** プロジェクトの機能（有効かどうか、見出し） */
  feature: FeatureKey;
  queryKeys: {
    conversations(projectId: number): readonly unknown[];
    conversation(projectId: number, conversationId: number): readonly unknown[];
  };
  /** 画面のアドレス（会話を指定しなければ新しい会話） */
  path(projectId: number, conversationId?: number): string;
  /** 応答の根拠を出すか（RAG だけ） */
  showSources: boolean;
  /** 一覧の会話の名前の下に出す文言（RAG はナレッジの名前。なければ null） */
  describe(conversation: C): string | null;
  /** 作った直後の会話の内容（メッセージなし） */
  emptyDetail(conversation: C): D;
  fetchConversations(projectId: number): Promise<C[]>;
  createConversation(projectId: number, input: I): Promise<C>;
  fetchConversation(projectId: number, conversationId: number): Promise<D>;
  updateConversationTitle(projectId: number, conversationId: number, title: string): Promise<C>;
  deleteConversation(projectId: number, conversationId: number): Promise<void>;
  openMessageStream(
    projectId: number,
    conversationId: number,
    request: ChatMessageCreateRequest,
    signal: AbortSignal,
  ): Promise<AsyncIterable<ConversationStreamLine<C, D['messages'][number]>>>;
};

/** チャットの会話 */
export const CHAT_CONVERSATIONS: ConversationKindApi<Conversation, ConversationDetail, null> = {
  kind: 'chat',
  feature: 'chat',
  queryKeys: chatQueryKeys,
  path: (projectId, conversationId) => chatPath(projectId, conversationId),
  showSources: false,
  describe: () => null,
  emptyDetail: (conversation) => ({ ...conversation, messages: [] }),
  fetchConversations: (projectId) => fetchConversations(projectId),
  createConversation: (projectId) => createConversation(projectId),
  fetchConversation: (projectId, id) => fetchConversation(projectId, id),
  updateConversationTitle: (projectId, id, title) => updateConversationTitle(projectId, id, title),
  deleteConversation: (projectId, id) => deleteConversation(projectId, id),
  openMessageStream: (projectId, id, request, signal) =>
    openMessageStream(projectId, id, request, signal),
};

/** RAG の会話（会話を作るときに、ナレッジの ID を選ぶ） */
export const RAG_CONVERSATIONS: ConversationKindApi<
  RagConversation,
  RagConversationDetail,
  number
> = {
  kind: 'rag',
  feature: 'rag',
  queryKeys: ragQueryKeys,
  path: (projectId, conversationId) => ragPath(projectId, conversationId),
  showSources: true,
  describe: (conversation) => conversation.knowledge_base.name,
  emptyDetail: (conversation) => ({ ...conversation, messages: [] }),
  fetchConversations: (projectId) => fetchRagConversations(projectId),
  createConversation: (projectId, knowledgeBaseId) =>
    createRagConversation(projectId, knowledgeBaseId),
  fetchConversation: (projectId, id) => fetchRagConversation(projectId, id),
  updateConversationTitle: (projectId, id, title) =>
    updateRagConversationTitle(projectId, id, title),
  deleteConversation: (projectId, id) => deleteRagConversation(projectId, id),
  openMessageStream: (projectId, id, request, signal) =>
    openRagMessageStream(projectId, id, request, signal),
};

/** 会話の種類ごとの処理（一覧・タイトルの変更のように、会話の中身を見ない処理で使う） */
export function conversationKindApi(kind: ConversationKind): ConversationKindApi {
  return kind === 'chat' ? CHAT_CONVERSATIONS : RAG_CONVERSATIONS;
}
