import { describe, expect, it } from 'vitest';
import { nameInitial } from '../../../src/services/text/nameInitial';

describe('nameInitial', () => {
  it.each([
    ['山田太郎', '山'],
    ['taro', 'T'],
    ['  山田 ', '山'],
    // サロゲートペアも1文字
    ['𠮷野', '𠮷'],
    ['', '?'],
    ['   ', '?'],
    // 大文字にすると2文字になる文字も1文字にする
    ['ßtraße', 'S'],
  ])('%s の頭文字は %s', (name, expected) => {
    expect(nameInitial(name)).toBe(expected);
  });
});
