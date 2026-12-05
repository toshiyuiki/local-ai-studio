import { describe, expect, it } from 'vitest';
import { formatTenths, parseTenths } from '../../../src/services/text/tenths';

describe('text/tenths', () => {
  it.each([
    ['1', 1],
    ['1.0', 1],
    [' 0.3 ', 0.3],
    ['.5', 0.5],
    ['2.', 2],
    ['10', 10],
  ])('%j は %s', (value, expected) => {
    expect(parseTenths(value)).toBe(expected);
  });

  it.each(['', 'abc', '-1', '1.05', '1e1', '0.33'])('%j は null', (value) => {
    expect(parseTenths(value)).toBeNull();
  });

  it('小数第 1 位まで出す', () => {
    expect(formatTenths(3)).toBe('3.0');
    expect(formatTenths(0.5)).toBe('0.5');
  });
});
