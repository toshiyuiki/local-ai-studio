// テーマ（03_ui_policy.md の「4.」の「明るいテーマ」、06_frontend_architecture.md の「8.」の「テーマ」）。
// 選択はブラウザ（localStorage）に覚える。サーバーには保存しない。
// index.html の <head> のスクリプトも、同じ保存の名前と決め方で data-theme を付ける（変えたら両方を直す）

/** テーマの選択（OS に合わせる・暗い・明るい） */
export type ThemePreference = 'system' | 'dark' | 'light';

/** 実際に表示するテーマ（<html> の data-theme の値） */
export type Theme = 'dark' | 'light';

/** 選択を覚える localStorage の名前 */
export const THEME_STORAGE_KEY = 'local-ai-studio.theme';

/** 選んだことがないとき・覚えた値が読めないときの選択（今までの見た目） */
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'dark';

/** OS の設定が明るいテーマかを調べる media query */
export const PREFERS_LIGHT_QUERY = '(prefers-color-scheme: light)';

/** ユーザーメニューに並べる順と文言 */
export const THEME_OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'OS に合わせる' },
  { value: 'dark', label: '暗い' },
  { value: 'light', label: '明るい' },
];

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'dark' || value === 'light';
}

/** 覚えた選択を読む（なければ、値が違えば、localStorage が使えなければ「暗い」） */
export function loadThemePreference(
  storage: Storage | undefined = safeLocalStorage(),
): ThemePreference {
  try {
    const value = storage?.getItem(THEME_STORAGE_KEY);
    return isThemePreference(value) ? value : DEFAULT_THEME_PREFERENCE;
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
}

/** 選択を覚える（localStorage が使えないときは何もしない。今の画面のテーマは変わる） */
export function saveThemePreference(
  preference: ThemePreference,
  storage: Storage | undefined = safeLocalStorage(),
): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // 保存できなくても、今の画面のテーマは切り替える（次に開いたときは「暗い」に戻る）
  }
}

/** 選択と OS の設定から、実際に表示するテーマを決める */
export function resolveTheme(preference: ThemePreference, osPrefersLight: boolean): Theme {
  if (preference === 'system') return osPrefersLight ? 'light' : 'dark';
  return preference;
}

// localStorage を読むだけで例外になるブラウザの設定があるため、ここで包む
function safeLocalStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
