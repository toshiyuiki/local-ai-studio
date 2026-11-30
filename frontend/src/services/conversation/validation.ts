import { countChars } from '../text/charCount';

// 会話の入力の確認（12_screen_chat.md の「3.」、21_api_llm_chat.md の「5.」。チャット・RAG で共通）

/** メッセージの最大の文字数 */
export const MESSAGE_MAX_LENGTH = 10000;

/** 会話のタイトルの最大の文字数 */
export const TITLE_MAX_LENGTH = 100;

/** メッセージが長すぎるときの文言 */
export const MESSAGE_TOO_LONG_MESSAGE = `${MESSAGE_MAX_LENGTH} 文字以内で入力してください`;

/** メッセージの入力の確認の結果 */
export type MessageCheck = {
  /** 送れるか（空・空白だけ・長すぎるときは送れない） */
  canSend: boolean;
  /** 入力欄の近くに出すエラー（長すぎるときだけ。空のときは出さない） */
  error: string | null;
};

/** メッセージの入力を確かめる（1〜10000 文字、空白だけは送れない） */
export function checkMessage(content: string): MessageCheck {
  if (countChars(content) > MESSAGE_MAX_LENGTH) {
    return { canSend: false, error: MESSAGE_TOO_LONG_MESSAGE };
  }
  return { canSend: content.trim() !== '', error: null };
}

/**
 * 会話のタイトルを確かめる（1〜100 文字。前後の空白は除かない）。
 * @returns エラーの文言。問題がなければ null
 */
export function validateTitle(title: string): string | null {
  if (title === '') return 'タイトルを入力してください';
  if (countChars(title) > TITLE_MAX_LENGTH) {
    return `タイトルは ${TITLE_MAX_LENGTH} 文字以内で入力してください`;
  }
  return null;
}
