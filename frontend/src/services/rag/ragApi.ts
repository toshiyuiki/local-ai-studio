import { apiFetch, apiFetchStream } from '../../api/client';
import { readNdjson, toStreamLine } from '../conversation/ndjson';
import type {
  ChatMessageCreateRequest,
  ConversationUpdateRequest,
  RagConversation,
  RagConversationCreateRequest,
  RagConversationDetail,
  RagStreamLine,
} from './types';

// RAG の会話の API（22_api_rag.md の「6.」）の呼び出し関数。作りはチャット（services/chat/chatApi.ts）と同じ。
// 401 はほかの API と同じく期限切れとして扱う（api/client.ts）

/** RAG の会話の API のパス */
function ragConversationsPath(projectId: number): string {
  return `/projects/${projectId}/rag/conversations`;
}

/** 自分の RAG の会話の一覧（updated_at の新しい順） */
export function fetchRagConversations(projectId: number): Promise<RagConversation[]> {
  return apiFetch<RagConversation[]>(ragConversationsPath(projectId));
}

/** 選んだナレッジで RAG の会話を作る（201） */
export function createRagConversation(
  projectId: number,
  knowledgeBaseId: number,
): Promise<RagConversation> {
  const body: RagConversationCreateRequest = { knowledge_base_id: knowledgeBaseId };
  return apiFetch<RagConversation>(ragConversationsPath(projectId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** RAG の会話の情報と、メッセージの一覧（古い順）。会話がなければ 404 の ApiError */
export function fetchRagConversation(
  projectId: number,
  conversationId: number,
): Promise<RagConversationDetail> {
  return apiFetch<RagConversationDetail>(`${ragConversationsPath(projectId)}/${conversationId}`);
}

/** RAG の会話のタイトルを変える */
export function updateRagConversationTitle(
  projectId: number,
  conversationId: number,
  title: string,
): Promise<RagConversation> {
  const body: ConversationUpdateRequest = { title };
  return apiFetch<RagConversation>(`${ragConversationsPath(projectId)}/${conversationId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

/** RAG の会話を削除する（204） */
export async function deleteRagConversation(
  projectId: number,
  conversationId: number,
): Promise<void> {
  await apiFetch<void>(`${ragConversationsPath(projectId)}/${conversationId}`, {
    method: 'DELETE',
  });
}

const LINE_TYPES: ReadonlySet<string> = new Set(['start', 'sources', 'delta', 'done', 'error']);

/** JSON の値を、RAG のストリーミングの行の型にする（type が想定と違えば StreamLineFormatError） */
export function toRagStreamLine(value: unknown): RagStreamLine {
  return toStreamLine<RagStreamLine>(value, LINE_TYPES);
}

/** ストリーミングの本文を、行の型に分けて1行ずつ返す */
export async function* readRagStream(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<RagStreamLine> {
  for await (const value of readNdjson(stream)) {
    yield toRagStreamLine(value);
  }
}

/**
 * メッセージを送り、応答のストリーミングを始める。
 * 返した値を for await で読むと、行（start・sources・delta・done・error）が1行ずつ届く。
 * @param signal 停止に使う（AbortController）
 * @throws ApiError ストリーミングが始まる前のエラー（400・403・404・409 など。401 は期限切れとして扱う）
 */
export async function openRagMessageStream(
  projectId: number,
  conversationId: number,
  request: ChatMessageCreateRequest,
  signal: AbortSignal,
): Promise<AsyncIterable<RagStreamLine>> {
  const stream = await apiFetchStream(
    `${ragConversationsPath(projectId)}/${conversationId}/messages`,
    { method: 'POST', body: JSON.stringify(request), signal },
  );
  return readRagStream(stream);
}
