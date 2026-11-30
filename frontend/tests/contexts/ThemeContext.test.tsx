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

  it('ThemeProvider の外で useTheme を使うとエラー', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useTheme())).toThrow('ThemeProvider');
  });
});
