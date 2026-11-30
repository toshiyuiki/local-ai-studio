import { apiFetch, apiFetchStream } from '../../api/client';
import { readNdjson, toStreamLine } from '../conversation/ndjson';
import type {
  ChatMessageCreateRequest,
  ChatStreamLine,
  Conversation,
  ConversationCreateRequest,
  ConversationDetail,
  ConversationUpdateRequest,
} from './types';

// チャットの API（21_api_llm_chat.md の「5.」）の呼び出し関数。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** 会話の API のパス */
function conversationsPath(projectId: number): string {
  return `/projects/${projectId}/conversations`;
}

/** 自分の会話の一覧（updated_at の新しい順） */
export function fetchConversations(projectId: number): Promise<Conversation[]> {
  return apiFetch<Conversation[]>(conversationsPath(projectId));
}

/** 会話を作る（201） */
export function createConversation(projectId: number): Promise<Conversation> {
  const body: ConversationCreateRequest = {};
  return apiFetch<Conversation>(conversationsPath(projectId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** 会話の情報と、メッセージの一覧（古い順）。会話がなければ 404 の ApiError */
export function fetchConversation(
  projectId: number,
  conversationId: number,
): Promise<ConversationDetail> {
  return apiFetch<ConversationDetail>(`${conversationsPath(projectId)}/${conversationId}`);
}

/** 会話のタイトルを変える */
export function updateConversationTitle(
  projectId: number,
  conversationId: number,
  title: string,
): Promise<Conversation> {
  const body: ConversationUpdateRequest = { title };
  return apiFetch<Conversation>(`${conversationsPath(projectId)}/${conversationId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

/** 会話を削除する（204） */
export async function deleteConversation(projectId: number, conversationId: number): Promise<void> {
  await apiFetch<void>(`${conversationsPath(projectId)}/${conversationId}`, { method: 'DELETE' });
}

const LINE_TYPES: ReadonlySet<string> = new Set(['start', 'delta', 'done', 'error']);

/** JSON の値を、ストリーミングの行の型にする（type が想定と違えば StreamLineFormatError） */
export function toChatStreamLine(value: unknown): ChatStreamLine {
  return toStreamLine<ChatStreamLine>(value, LINE_TYPES);
}

/** ストリーミングの本文を、行の型に分けて1行ずつ返す */
export async function* readChatStream(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<ChatStreamLine> {
  for await (const value of readNdjson(stream)) {
    yield toChatStreamLine(value);
  }
}

/**
 * メッセージを送り、応答のストリーミングを始める。
 * 返した値を for await で読むと、行（start・delta・done・error）が1行ずつ届く。
 * @param signal 停止に使う（AbortController）
 * @throws ApiError ストリーミングが始まる前のエラー（400・403・404・409 など。401 は期限切れとして扱う）
 */
export async function openMessageStream(
  projectId: number,
  conversationId: number,
  request: ChatMessageCreateRequest,
  signal: AbortSignal,
): Promise<AsyncIterable<ChatStreamLine>> {
  const stream = await apiFetchStream(
    `${conversationsPath(projectId)}/${conversationId}/messages`,
    { method: 'POST', body: JSON.stringify(request), signal },
  );
  return readChatStream(stream);
}
