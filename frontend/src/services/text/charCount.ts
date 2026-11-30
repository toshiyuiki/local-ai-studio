// 文字数の数え方（画面の入力の確認で共通に使う）

/** 文字数を数える（絵文字などのサロゲートペアも1文字として数える。backend の数え方に合わせる） */
export function countChars(value: string): number {
  return Array.from(value).length;
}
