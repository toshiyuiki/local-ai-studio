import { projectPath } from '../projects/features';

// RAG チャットの画面のアドレス（13_screen_rag.md の「1.」）。
// RAG チャットの画面と、会話の一覧（右のカラム）で使う

/** RAG チャットの画面のアドレス（会話を指定しなければ新しい会話） */
export function ragPath(projectId: number, conversationId?: number): string {
  const base = projectPath(projectId, 'rag');
  return conversationId === undefined ? base : `${base}/${conversationId}`;
}
