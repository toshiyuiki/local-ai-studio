import { useLayoutEffect, useRef } from 'react';

/** px の値（「23.8px」）を数にする。読めなければ 0 */
function px(value: string): number {
  const number = parseFloat(value);
  return Number.isFinite(number) ? number : 0;
}

// 複数行の入力欄の高さを、入力に合わせて変える（表示のための DOM の操作なので View の中で使う）。
// 1 行から始め、maxRows 行まで伸ばす。それより多いときは入力欄の中を縦にスクロールする。
// 値が変わるたびに測り直す（送信して空になったとき・行が減ったときは縮む）。
// 入力欄には rows={1} を付け、CSS で resize をなくしておく
export function useAutoResizeTextArea(value: string, maxRows: number) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!textarea) return;
    const style = getComputedStyle(textarea);
    const lineHeight = px(style.lineHeight);
    // 行の高さが分からない（line-height: normal、テストの環境など）ときは、ブラウザに任せる
    if (lineHeight === 0) return;
    const padding = px(style.paddingTop) + px(style.paddingBottom);
    const border = px(style.borderTopWidth) + px(style.borderBottomWidth);

    // いったん高さを戻してから、中身の高さ（scrollHeight。padding を含み、border を含まない）を測る
    textarea.style.height = 'auto';
    const contentHeight = textarea.scrollHeight + border;
    const maxHeight = lineHeight * maxRows + padding + border;
    textarea.style.height = `${Math.min(contentHeight, maxHeight)}px`;
    textarea.style.overflowY = contentHeight > maxHeight ? 'auto' : 'hidden';
  }, [value, maxRows]);

  return ref;
}
