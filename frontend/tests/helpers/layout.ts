import { screen, within } from '@testing-library/react';

// 画面全体のテストで使う、画面の配置の部品の取り出し（17_screen_layout.md）

/** 右のカラム「会話の履歴」の中の会話の一覧（チャット・RAG の画面） */
export function conversationHistory(): HTMLElement {
  const aside = screen.getByRole('complementary', { name: '会話の履歴' });
  return within(aside).getByRole('region', { name: '会話の一覧' });
}

/** 右のカラム「会話の履歴」の中の会話の一覧（出るまで待つ） */
export async function findConversationHistory(): Promise<HTMLElement> {
  const aside = await screen.findByRole('complementary', { name: '会話の履歴' });
  return within(aside).getByRole('region', { name: '会話の一覧' });
}
