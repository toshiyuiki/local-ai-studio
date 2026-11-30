import { vi } from 'vitest';

// 今の日時を固定する（会話の履歴の日付の分け方のテスト。17_screen_layout.md の「4.」）

/** 今の日時を固定する（Date だけを偽物にし、タイマーは本物のまま。waitFor などを止めないため） */
export function fixNow(iso: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

/** fixNow で固定した日時を戻す */
export function restoreNow(): void {
  vi.useRealTimers();
}

/** 日時（ISO 8601）の、ブラウザのタイムゾーンでの時刻（「14:02」） */
export function localTime(iso: string): string {
  return new Date(iso).toTimeString().slice(0, 5);
}
