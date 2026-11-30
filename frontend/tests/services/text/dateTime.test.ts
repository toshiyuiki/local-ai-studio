import { describe, expect, it } from 'vitest';
import { formatDateTime, formatDateTimeWithSeconds } from '../../../src/services/text/dateTime';

describe('text/dateTime', () => {
  it('日時を「YYYY-MM-DD HH:mm」の形（ブラウザのタイムゾーン）にする', () => {
    // タイムゾーンに依存しないように、ブラウザのタイムゾーンで作った日時で確かめる
    const local = new Date(2026, 10, 3, 9, 5);
    expect(formatDateTime(local.toISOString())).toBe('2026-11-03 09:05');
  });

  it('読めない日時は、そのまま返す', () => {
    expect(formatDateTime('不明')).toBe('不明');
  });

  it('秒までの形「YYYY-MM-DD HH:mm:ss」にする（操作ログ）', () => {
    const local = new Date(2026, 10, 21, 10, 0, 5);
    expect(formatDateTimeWithSeconds(local.toISOString())).toBe('2026-11-21 10:00:05');
    expect(formatDateTimeWithSeconds('不明')).toBe('不明');
  });
});
