// 小数第 1 位までの数（0.1 刻み）の読み取りと表示（入力の確認で共通に使う。
// 効果音の長さ（19_screen_sound.md）、ボイスの速さ・スタイルの強さ・声の高さ（1A_screen_voice.md））

/**
 * 入力欄の文字列を数にする。0 以上で、0.1 の倍数（小数第 1 位まで）でなければ null。
 * 0.3 は 2 進数では 0.1 の 3 倍ちょうどにならないため、10 倍して整数に近いかで確かめる
 */
export function parseTenths(value: string): number | null {
  const trimmed = value.trim();
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(trimmed)) return null;
  const tenths = Math.round(Number(trimmed) * 10);
  if (Math.abs(Number(trimmed) * 10 - tenths) > 1e-6) return null;
  return tenths / 10;
}

/** 小数第 1 位まで出す（0.5 → 「0.5」、3 → 「3.0」） */
export function formatTenths(value: number): string {
  return value.toFixed(1);
}
