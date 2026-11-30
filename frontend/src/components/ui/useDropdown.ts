import { useEffect, useRef, useState } from 'react';

/**
 * ヘッダーのメニュー（ユーザーメニュー・プロジェクトの切り替え）の開閉。
 * 開いている間だけ、メニューの外を押したときと Esc キーで閉じる。
 * 開閉は表示だけに関わる状態なので、View の中で使う
 */
export function useDropdown() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return {
    open,
    containerRef,
    toggle: () => setOpen((value) => !value),
    /** メニューの項目を選んだら、閉じてから処理を呼ぶ */
    select: (action: () => void) => {
      setOpen(false);
      action();
    },
  };
}
