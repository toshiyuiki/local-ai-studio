import { describe, expect, it } from 'vitest';
import { classNames } from '../../../src/components/ui/classNames';

describe('classNames', () => {
  it('渡した順に空白でつなぎ、false・null・undefined・空の文字は飛ばす', () => {
    expect(classNames('button', false, null, undefined, '', 'extra')).toBe('button extra');
    expect(classNames()).toBe('');
  });
});
