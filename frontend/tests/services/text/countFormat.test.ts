import { describe, expect, it } from 'vitest';
import { formatCount } from '../../../src/services/text/countFormat';

describe('text/countFormat', () => {
  it('数を3桁ごとにカンマで区切る', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(12034)).toBe('12,034');
    expect(formatCount(300000)).toBe('300,000');
    expect(formatCount(1234567)).toBe('1,234,567');
  });
});
