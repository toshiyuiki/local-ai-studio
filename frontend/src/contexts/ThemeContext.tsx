import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  PREFERS_LIGHT_QUERY,
  THEME_STORAGE_KEY,
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
  type ThemePreference,
} from '../services/theme/themePreference';

type ThemeContextValue = {
  /** 今の選択（OS に合わせる・暗い・明るい） */
  preference: ThemePreference;
  /** 選択を変える（すぐにテーマを変え、ブラウザに覚える） */
  setPreference: (preference: ThemePreference) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

/** OS の設定（明るいテーマか）を調べる MediaQueryList（matchMedia がない環境では null で、暗い扱いにする） */
function getPrefersLightQuery(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(PREFERS_LIGHT_QUERY) : null;
}

// テーマの状態を持ち、実際のテーマを <html> の data-theme に付ける。
// 「OS に合わせる」の間は、OS の設定の変化を聞いてすぐに切り替える。
// ほかのタブで選び直したときも、storage イベントで読み直してすぐに切り替える
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => loadThemePreference());

  useEffect(() => {
    const query = getPrefersLightQuery();
    const apply = () => {
      document.documentElement.dataset.theme = resolveTheme(preference, query?.matches ?? false);
    };
    apply();
    if (preference !== 'system' || !query) return;
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, [preference]);

  // ほかのタブで選び直したら、覚えた選択を読み直す（09_frontend_shared.md の「6.」）。
  // key が null のときは、ほかのタブが localStorage をすべて消した（既定の「暗い」になる）。
  // 同じタブの保存では storage イベントは起きないので、ここでは保存しない。
  // storageArea は見ない（sessionStorage の変化でも読み直すが、読むのは localStorage なので害はない）
  useEffect(() => {
    const reload = () => setPreferenceState(loadThemePreference());
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY || event.key === null) {
        reload();
      }
    };
    window.addEventListener('storage', onStorage);
    // 最初に読んでから聞き始めるまでの間に選び直されていても取りこぼさないよう、1 回読み直す
    // （値が同じなら描き直さない）
    reload();
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    saveThemePreference(next);
    setPreferenceState(next);
  }, []);

  const value = useMemo(() => ({ preference, setPreference }), [preference, setPreference]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** テーマの選択と、選択を変える関数 */
// eslint-disable-next-line react-refresh/only-export-components
export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) {
    throw new Error('useTheme は ThemeProvider の中で使う');
  }
  return value;
}
