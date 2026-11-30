import { describe, expect, it } from 'vitest';
import { conversationTitle } from '../../../src/services/conversation/format';

describe('conversationTitle', () => {
  it('タイトルがない会話は「新しい会話」', () => {
    expect(conversationTitle({ title: null })).toBe('新しい会話');
    expect(conversationTitle({ title: 'Docker' })).toBe('Docker');
  });
});
