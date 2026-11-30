import { projectPath } from '../projects/features';

// チャットの画面のアドレス（12_screen_chat.md の「1.」）。
// チャットの画面と、会話の一覧（右のカラム）で使う

/** チャットの画面のアドレス（会話を指定しなければ新しい会話） */
export function chatPath(projectId: number, conversationId?: number): string {
  const base = projectPath(projectId, 'chat');
  return conversationId === undefined ? base : `${base}/${conversationId}`;
}
