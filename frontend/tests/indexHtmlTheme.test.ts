import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_STORAGE_KEY,
  loadThemePreference,
  resolveTheme,
} from '../src/services/theme/themePreference';
// Vite の ?raw で、index.html の中身を文字として読む
import html from '../index.html?raw';

// index.html の <head> のテーマのスクリプトが、themePreference.ts と同じ結果になることを確かめる
// （06_frontend_architecture.md の「8.」の「テーマ」。保存の名前と決め方を変えたら両方を直す）

const script = /<script id="theme-init">([\s\S]*?)<\/script>/.exec(html)?.[1];

function runThemeScript() {
  if (!script) throw new Error('index.html にテーマのスクリプト（#theme-init）がありません');
  new Function(script)();
  return document.documentElement.dataset.theme;
}

function stubOsLight(light: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: light })),
  );
}

describe('index.html のテーマのスクリプト', () => {
  afterEach(() => {
    delete document.documentElement.dataset.theme;
    vi.restoreAllMocks();
  });

  it.each([
    [null, false],
    [null, true],
    ['dark', true],
    ['light', false],
    ['system', true],
    ['system', false],
    ['blue', true],
  ])(
    '覚えた値 %s・OS が明るい %s のとき、themePreference.ts と同じテーマにする',
    (stored, light) => {
      stubOsLight(light);
      if (stored !== null) window.localStorage.setItem(THEME_STORAGE_KEY, stored);

      expect(runThemeScript()).toBe(resolveTheme(loadThemePreference(), light));
    },
  );

  it('matchMedia がない環境では、「OS に合わせる」は暗い（ThemeContext と同じ）', () => {
    vi.stubGlobal('matchMedia', undefined);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'system');

    expect(runThemeScript()).toBe('dark');
  });

  it('localStorage が使えないときは「暗い」', () => {
    stubOsLight(true);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('使えません');
    });

    expect(runThemeScript()).toBe('dark');
  });
});
