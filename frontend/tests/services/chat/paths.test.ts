import { describe, expect, it } from 'vitest';
import { chatPath } from '../../../src/services/chat/paths';

describe('chatPath', () => {
  it('画面のアドレス', () => {
    expect(chatPath(1)).toBe('/projects/1/chat');
    expect(chatPath(1, 10)).toBe('/projects/1/chat/10');
  });
});
