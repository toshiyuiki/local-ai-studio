import { describe, expect, it } from 'vitest';
import { parseRouteId } from '../../../src/services/routing/routeParams';

describe('parseRouteId', () => {
  it.each([
    ['1', 1],
    ['42', 42],
  ])('%s は %d', (value, expected) => {
    expect(parseRouteId(value)).toBe(expected);
  });

  it.each([undefined, '', '0', '-1', '01', '1.5', 'abc', '1a', '99999999999999999999'])(
    '%s は null（存在しないものとして扱う）',
    (value) => {
      expect(parseRouteId(value)).toBeNull();
    },
  );
});
