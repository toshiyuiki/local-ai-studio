import { describe, expect, it } from 'vitest';
import {
  collectErrors,
  hasErrors,
  validateDescription,
  validateDisplayName,
  validateLoginId,
  validatePassword,
  validateKnowledgeBaseName,
  validateProjectName,
} from '../../../src/services/admin/validation';

describe('admin/validation', () => {
  it.each(['abc', 'yamada.taro', 'user_01', 'a-b', 'a'.repeat(32)])(
    'ログイン ID「%s」は正しい',
    (value) => {
      expect(validateLoginId(value)).toBeNull();
    },
  );

  it.each(['ab', 'a'.repeat(33), 'Yamada', 'yamada taro', 'やまだ', 'a@b'])(
    'ログイン ID「%s」は誤り',
    (value) => {
      expect(validateLoginId(value)).toContain('3〜32文字');
    },
  );

  it('ログイン ID が空のときは、入力するように伝える', () => {
    expect(validateLoginId('')).toBe('ログイン ID を入力してください');
  });

  it('表示名は1〜50文字（絵文字も1文字と数える）', () => {
    expect(validateDisplayName('')).toBe('表示名を入力してください');
    expect(validateDisplayName('あ'.repeat(50))).toBeNull();
    expect(validateDisplayName('😀'.repeat(50))).toBeNull();
    expect(validateDisplayName('あ'.repeat(51))).toBe('表示名は50文字以内にしてください');
  });

  it('パスワードは8〜128文字', () => {
    expect(validatePassword('')).toBe('パスワードを入力してください');
    expect(validatePassword('a'.repeat(7))).toBe('パスワードは8〜128文字にしてください');
    expect(validatePassword('a'.repeat(8))).toBeNull();
    expect(validatePassword('a'.repeat(128))).toBeNull();
    expect(validatePassword('a'.repeat(129))).toBe('パスワードは8〜128文字にしてください');
  });

  it('プロジェクトの名称は1〜100文字、説明は0〜1000文字', () => {
    expect(validateProjectName('')).toBe('名称を入力してください');
    expect(validateProjectName('a'.repeat(100))).toBeNull();
    expect(validateProjectName('a'.repeat(101))).toBe('名称は100文字以内にしてください');
    // ナレッジの名称も同じ規則
    expect(validateKnowledgeBaseName('')).toBe('名称を入力してください');
    expect(validateKnowledgeBaseName('a'.repeat(100))).toBeNull();
    expect(validateKnowledgeBaseName('a'.repeat(101))).toBe('名称は100文字以内にしてください');
    expect(validateDescription('')).toBeNull();
    expect(validateDescription('a'.repeat(1000))).toBeNull();
    expect(validateDescription('a'.repeat(1001))).toBe('説明は1000文字以内にしてください');
  });

  it('collectErrors はエラーのある項目だけを集める', () => {
    const errors = collectErrors({ a: null, b: 'エラー' });
    expect(errors).toEqual({ b: 'エラー' });
    expect(hasErrors(errors)).toBe(true);
    expect(hasErrors(collectErrors({ a: null }))).toBe(false);
  });
});
