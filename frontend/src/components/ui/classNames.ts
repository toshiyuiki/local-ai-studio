// 要素のクラス名をつなぐ（false・null・undefined・空の文字は飛ばす）。共通の UI 部品で使う
export function classNames(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}
