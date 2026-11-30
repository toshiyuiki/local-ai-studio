// 会話の表示の形（12_screen_chat.md・13_screen_rag.md の「3.」）。
// チャット・RAG チャットの画面と、会話の一覧（右のカラム）で共通に使う

/** タイトルがない会話の名前 */
export const UNTITLED_CONVERSATION = '新しい会話';

/** 会話の名前（タイトルがなければ「新しい会話」） */
export function conversationTitle(conversation: { title: string | null }): string {
  return conversation.title ?? UNTITLED_CONVERSATION;
}
