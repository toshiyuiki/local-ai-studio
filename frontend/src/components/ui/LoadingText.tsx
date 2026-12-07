import { classNames } from './classNames';

export type LoadingTextProps = {
  /** 付けるクラス */
  className?: string;
};

// 読み込み中の表示：回る輪だけを出し、「読み込み中…」は読み上げにだけ残す（role="status" で読み上げる）。
// 17_screen_layout.md の「12.」（フェーズ23）
export default function LoadingText({ className }: LoadingTextProps) {
  return (
    <p className={classNames('loading-text', className)} role="status">
      <span className="loading-text__spinner" aria-hidden="true" />
      <span className="visually-hidden">読み込み中…</span>
    </p>
  );
}
