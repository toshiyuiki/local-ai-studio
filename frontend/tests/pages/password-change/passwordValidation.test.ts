import { describe, expect, it } from 'vitest';
import { validatePasswordChange } from '../../../src/pages/password-change/passwordValidation';
import { countChars } from '../../../src/services/text/charCount';

describe('validatePasswordChange', () => {
  it.each([
    ['今のパスワード', '', 'new-password', 'new-password'],
    ['新しいパスワード', 'old-password', '', 'new-password'],
    ['確認', 'old-password', 'new-password', ''],
  ])('%sが空のときは、すべて入力するように伝える', (_label, current, next, confirm) => {
    expect(validatePasswordChange(current, next, confirm)).toBe('すべての項目を入力してください');
  });

  it.each([
    ['7文字', 'a'.repeat(7)],
    ['129文字', 'a'.repeat(129)],
  ])('新しいパスワードが%sのときは、文字数を伝える', (_label, value) => {
    expect(validatePasswordChange('old-password', value, value)).toBe(
      '新しいパスワードは8〜128文字で入力してください',
    );
  });

  it.each([
    ['8文字', 'a'.repeat(8)],
    ['128文字', 'a'.repeat(128)],
  ])('新しいパスワードが%sのときは、問題なし', (_label, value) => {
    expect(validatePasswordChange('old-password', value, value)).toBeNull();
  });

  it('新しいパスワードと確認が一致しないときは、その旨を伝える', () => {
    expect(validatePasswordChange('old-password', 'new-password1', 'new-password2')).toBe(
      '新しいパスワードと確認が一致しません',
    );
  });

  it('絵文字（サロゲートペア）も1文字として数える', () => {
    expect(countChars('😀'.repeat(8))).toBe(8);
    expect(validatePasswordChange('old', '😀'.repeat(8), '😀'.repeat(8))).toBeNull();
  });
});
