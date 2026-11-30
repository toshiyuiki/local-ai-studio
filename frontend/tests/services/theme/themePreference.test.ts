import { describe, expect, it } from 'vitest';
import {
  THEME_OPTIONS,
  THEME_STORAGE_KEY,
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
} from '../../../src/services/theme/themePreference';

/** 読み書きで例外を出す localStorage（ブラウザの設定で使えないとき） */
const BROKEN_STORAGE = {
  getItem: () => {
    throw new Error('使えません');
  },
  setItem: () => {
    throw new Error('使えません');
  },
} as unknown as Storage;

describe('themePreference', () => {
  it('選択肢は「OS に合わせる」「暗い」「明るい」の順', () => {
    expect(THEME_OPTIONS.map((option) => [option.value, option.label])).toEqual([
      ['system', 'OS に合わせる'],
      ['dark', '暗い'],
      ['light', '明るい'],
    ]);
  });

  it('覚えた選択を読む。なければ、値が違えば「暗い」', () => {
    expect(loadThemePreference()).toBe('dark');

    saveThemePreference('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(loadThemePreference()).toBe('light');
    saveThemePreference('system');
    expect(loadThemePreference()).toBe('system');

    window.localStorage.setItem(THEME_STORAGE_KEY, 'blue');
    expect(loadThemePreference()).toBe('dark');
  });

  it('localStorage が使えないときも例外を出さない（読むと「暗い」）', () => {
    expect(loadThemePreference(BROKEN_STORAGE)).toBe('dark');
    expect(() => saveThemePreference('light', BROKEN_STORAGE)).not.toThrow();
  });

  it('実際のテーマ：「OS に合わせる」は OS の設定に従い、ほかは選んだとおり', () => {
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('light', false)).toBe('light');
  });
});
