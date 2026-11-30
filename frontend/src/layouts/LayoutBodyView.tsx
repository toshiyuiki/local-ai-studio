import type { ReactNode } from 'react';

/** 右のカラム（17_screen_layout.md の「4.」） */
export type LayoutAside = {
  /** 右のカラムの名前（読み上げ用。「会話の履歴」） */
  label: string;
  /** 右のカラムの中身 */
  content: ReactNode;
};

export type LayoutBodyViewProps = {
  /** サイドバー（左。なければ出さない） */
  sidebar?: ReactNode;
  /** 右のカラム（なければ出さず、メインが右端まで広がる） */
  aside?: LayoutAside | null;
  /** メインの中身 */
  children: ReactNode;
};

// ヘッダーの下の領域：サイドバー（左、ある画面だけ）、メイン（中央）、右のカラム（ある画面だけ）
export default function LayoutBodyView({ sidebar, aside, children }: LayoutBodyViewProps) {
  return (
    <>
      {sidebar}
      <main className="app-layout__main">{children}</main>
      {aside && (
        <aside className="app-layout__aside" aria-label={aside.label}>
          {aside.content}
        </aside>
      )}
    </>
  );
}
