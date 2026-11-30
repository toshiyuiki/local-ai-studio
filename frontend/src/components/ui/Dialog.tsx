import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';

export type DialogProps = {
  /** 見出し */
  title: string;
  /** 閉じる操作（Esc キー）のときに呼ぶ */
  onClose: () => void;
  children: ReactNode;
};

// 開いたときに最初に移る入力欄（なければ最初のボタンなど）
const INPUT_SELECTOR = 'input:not([disabled]), select:not([disabled]), textarea:not([disabled])';
const FOCUSABLE_SELECTOR = INPUT_SELECTOR + ', button:not([disabled]), a[href]';

// ダイアログ。表示している間だけ描画する（開閉は呼び出し側が決める）。
// Esc キーで閉じる。背景を押しても閉じない（入力中の誤操作を防ぐため）
export default function Dialog({ title, onClose, children }: DialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // 最新の onClose を、Esc キーの処理から呼べるようにする（処理を登録し直さないため）
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // 開いたら最初の入力欄に移る
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const target =
      dialog.querySelector<HTMLElement>(INPUT_SELECTOR) ??
      dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ??
      dialog;
    target.focus();
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onCloseRef.current();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="dialog-backdrop">
      <div
        ref={dialogRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <h2 id={titleId} className="dialog__title">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
