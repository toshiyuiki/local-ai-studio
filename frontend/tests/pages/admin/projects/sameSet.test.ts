import { describe, expect, it } from 'vitest';
import { sameSet } from '../../../../src/pages/admin/projects/sameSet';

describe('sameSet', () => {
  it('ID の集まりが同じか（並び順は問わない）', () => {
    expect(sameSet(new Set([1, 2]), new Set([2, 1]))).toBe(true);
    expect(sameSet(new Set([1]), new Set([1, 2]))).toBe(false);
    expect(sameSet(new Set(), new Set())).toBe(true);
  });

  it('並び順を問わずに、同じ名前の集まりかを比べる', () => {
    expect(sameSet(new Set(['a', 'b']), new Set(['b', 'a']))).toBe(true);
    expect(sameSet(new Set(['a']), new Set(['a', 'b']))).toBe(false);
    expect(sameSet(new Set(['a', 'c']), new Set(['a', 'b']))).toBe(false);
  });
});
