import { describe, expect, it } from 'vitest';
import {
  MESSAGE_TOO_LONG_MESSAGE,
  checkMessage,
  validateTitle,
} from '../../../src/services/conversation/validation';

describe('checkMessage', () => {
  it('空・空白だけは送れないが、エラーは出さない', () => {
    expect(checkMessage('')).toEqual({ canSend: false, error: null });
    expect(checkMessage(' \n\t　')).toEqual({ canSend: false, error: null });
  });

  it('1〜10000 文字は送れる（絵文字は1文字と数える）', () => {
    expect(checkMessage('a')).toEqual({ canSend: true, error: null });
    expect(checkMessage('😀'.repeat(10000))).toEqual({ canSend: true, error: null });
  });

  it('10000 文字を超えたら送れず、「10000 文字以内で入力してください」', () => {
    expect(checkMessage('a'.repeat(10001))).toEqual({
      canSend: false,
      error: MESSAGE_TOO_LONG_MESSAGE,
    });
    expect(MESSAGE_TOO_LONG_MESSAGE).toBe('10000 文字以内で入力してください');
  });
});

describe('validateTitle', () => {
  it('1〜100 文字なら null（前後の空白は除かない）', () => {
    expect(validateTitle(' a ')).toBeNull();
    expect(validateTitle('あ'.repeat(100))).toBeNull();
  });

  it('空・100 文字を超えたらエラー', () => {
    expect(validateTitle('')).toBe('タイトルを入力してください');
    expect(validateTitle('あ'.repeat(101))).toBe('タイトルは 100 文字以内で入力してください');
  });
});
