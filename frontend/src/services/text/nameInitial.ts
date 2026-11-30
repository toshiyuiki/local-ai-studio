/**
 * 表示名の頭文字（ヘッダーのユーザーメニューの丸いアイコン。17_screen_layout.md の「5.」）。
 * 前後の空白を除いた最初の1文字（サロゲートペアも1文字）を返し、英字は大文字にする。表示名が空なら「?」
 */
export function nameInitial(name: string): string {
  const first = Array.from(name.trim())[0];
  // 大文字にすると2文字になる文字（ß → SS など）があるので、大文字にしたあとも1文字に切る
  return first ? Array.from(first.toUpperCase())[0] : '?';
}
