// アイコン（components/ui/Icon.tsx）の確かめ方。jsdom では SVG を読み込まないので、
// data-icon（名前）で確かめる（06_frontend_architecture.md の「8.」の「アイコン」）

/** 要素の中のアイコンの名前（並びの順） */
export function iconNames(element: Element): (string | null)[] {
  return [...element.querySelectorAll('[data-icon]')].map((icon) => icon.getAttribute('data-icon'));
}
