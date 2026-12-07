import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, useTheme } from '../../src/contexts/ThemeContext';
import { THEME_STORAGE_KEY } from '../../src/services/theme/themePreference';

/** OS の設定（prefers-color-scheme）を差し替える。setLight で変化を知らせる */
function stubOsTheme(initialLight: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: initialLight,
    media: '(prefers-color-scheme: light)',
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query),
  );
  return {
    listeners,
    setLight(light: boolean) {
      query.matches = light;
      listeners.forEach((listener) => listener());
    },
  };
}

function renderTheme() {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ThemeProvider>{children}</ThemeProvider>
  );
  return renderHook(() => useTheme(), { wrapper });
}

const dataTheme = () => document.documentElement.dataset.theme;

describe('ThemeContext', () => {
  afterEach(() => {
    delete document.documentElement.dataset.theme;
    // vi.spyOn で差し替えたものを戻す（テストが途中で失敗しても戻るよう、ここで戻す）
    vi.restoreAllMocks();
  });

  it('選んだことがないときは「暗い」で、<html> に data-theme="dark" を付ける', () => {
    stubOsTheme(true);
    const { result } = renderTheme();

    expect(result.current.preference).toBe('dark');
    expect(dataTheme()).toBe('dark');
  });

  it('覚えた選択で始め、選び直すとすぐに data-theme を変えてブラウザに覚える', () => {
    stubOsTheme(false);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    const { result } = renderTheme();
    expect(result.current.preference).toBe('light');
    expect(dataTheme()).toBe('light');

    act(() => result.current.setPreference('dark'));
    expect(result.current.preference).toBe('dark');
    expect(dataTheme()).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('「OS に合わせる」の間は OS の設定に従い、変わったらすぐに切り替える。ほかを選ぶと聞くのをやめる', () => {
    const os = stubOsTheme(true);
    const { result } = renderTheme();

    act(() => result.current.setPreference('system'));
    expect(dataTheme()).toBe('light');

    act(() => os.setLight(false));
    expect(dataTheme()).toBe('dark');

    act(() => result.current.setPreference('light'));
    expect(os.listeners.size).toBe(0);
    act(() => os.setLight(false));
    expect(dataTheme()).toBe('light');
  });

  it('matchMedia がない環境では、「OS に合わせる」は暗いテーマ', () => {
    vi.stubGlobal('matchMedia', undefined);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'system');
    renderTheme();

    expect(dataTheme()).toBe('dark');
  });

  describe('ほかのタブで選び直したとき（storage イベント）', () => {
    /** ほかのタブが localStorage を変えたときのイベントを送る（このタブの localStorage も先に変える） */
    function changeInOtherTab(key: string | null, value: string | null) {
      if (key === null) {
        window.localStorage.clear();
      } else if (value === null) {
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, value);
      }
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
      });
    }

    it('選択と data-theme がすぐに変わる', () => {
      stubOsTheme(false);
      const { result } = renderTheme();
      expect(dataTheme()).toBe('dark');

      changeInOtherTab(THEME_STORAGE_KEY, 'light');
      expect(result.current.preference).toBe('light');
      expect(dataTheme()).toBe('light');
    });

    it('「OS に合わせる」に変わったら、OS の設定に従い、その変化も聞く', () => {
      const os = stubOsTheme(true);
      const { result } = renderTheme();

      changeInOtherTab(THEME_STORAGE_KEY, 'system');
      expect(result.current.preference).toBe('system');
      expect(dataTheme()).toBe('light');

      act(() => os.setLight(false));
      expect(dataTheme()).toBe('dark');
    });

    it('覚えた値が消されたら（1 つだけ・すべて）、既定の「暗い」になる', () => {
      stubOsTheme(false);
      window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
      const { result } = renderTheme();
      expect(dataTheme()).toBe('light');

      changeInOtherTab(THEME_STORAGE_KEY, null);
      expect(result.current.preference).toBe('dark');
      expect(dataTheme()).toBe('dark');

      changeInOtherTab(THEME_STORAGE_KEY, 'light');
      expect(dataTheme()).toBe('light');
      changeInOtherTab(null, null);
      expect(result.current.preference).toBe('dark');
      expect(dataTheme()).toBe('dark');
    });

    it('値が正しくないときは、既定の「暗い」になる', () => {
      stubOsTheme(false);
      window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
      const { result } = renderTheme();

      changeInOtherTab(THEME_STORAGE_KEY, 'purple');
      expect(result.current.preference).toBe('dark');
      expect(dataTheme()).toBe('dark');
    });

    it('ほかの名前の変化では読み直さない', () => {
      stubOsTheme(false);
      window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
      const { result } = renderTheme();

      // 覚えた値を変えておき、読み直したら分かるようにする
      window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: 'other-key', newValue: 'x' }));
      });
      expect(result.current.preference).toBe('light');
      expect(dataTheme()).toBe('light');
    });

    it('画面を閉じたら聞くのをやめる', () => {
      stubOsTheme(false);
      const addSpy = vi.spyOn(window, 'addEventListener');
      const removeSpy = vi.spyOn(window, 'removeEventListener');
      const { unmount } = renderTheme();
      const added = addSpy.mock.calls.filter(([type]) => type === 'storage');
      expect(added).toHaveLength(1);

      unmount();
      const removed = removeSpy.mock.calls.filter(([type]) => type === 'storage');
      expect(removed).toHaveLength(1);
      expect(removed[0][1]).toBe(added[0][1]);
    });
  });

  it('ThemeProvider の外で useTheme を使うとエラー', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useTheme())).toThrow('ThemeProvider');
  });
});
