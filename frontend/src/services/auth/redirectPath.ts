/** ログイン画面へ渡す情報（location.state） */
export type LoginLocationState = {
  /** ログインに成功したら戻る画面のパス */
  from?: string;
};

/**
 * ログイン後に戻る画面のパスを返す。
 * アプリ内のパス（`/` で始まり、`//` で始まらない）で、ログイン画面以外のときだけ使う。
 * それ以外（//example.com など、ほかのサイトへ移るもの）は `/` にする
 */
export function redirectPath(state: unknown): string {
  const from = (state as LoginLocationState | null)?.from;
  if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')) {
    if (from !== '/login' && !from.startsWith('/login?')) return from;
  }
  return '/';
}
