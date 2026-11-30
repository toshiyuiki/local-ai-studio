import { describe, expect, it } from 'vitest';
import { redirectPath } from '../../../src/services/auth/redirectPath';

describe('redirectPath（ログイン後に戻る画面）', () => {
  it.each([
    ['/chat', '/chat'],
    ['/account/password?x=1', '/account/password?x=1'],
  ])('アプリ内のパス %s は、そのまま使う', (from, expected) => {
    expect(redirectPath({ from })).toBe(expected);
  });

  it.each([
    ['ほかのサイト（//）', '//evil.example.com'],
    ['ほかのサイト（https:）', 'https://evil.example.com'],
    ['ログイン画面', '/login'],
    ['ログイン画面（クエリ付き）', '/login?next=/chat'],
    ['空文字', ''],
  ])('%sは / にする', (_label, from) => {
    expect(redirectPath({ from })).toBe('/');
  });

  it.each([null, undefined, {}, { from: 123 }])(
    'もとの画面がない（%o）ときは / にする',
    (state) => {
      expect(redirectPath(state)).toBe('/');
    },
  );
});
