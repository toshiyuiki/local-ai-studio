import type { ReactNode } from 'react';
import type { StatusTone } from '../../services/text/statusTone';
import { classNames } from './classNames';

type StatusTextProps = {
  /** 文字の色（null のときは色を付けない） */
  tone: StatusTone | null;
  /** 足すクラス（画面ごとの太さなど） */
  className?: string;
  children: ReactNode;
};

// 状態の文字（「処理中」「完了」「エラー」など）。状態の色を付ける（03_ui_policy.md の「4.」の「色」の注）
export default function StatusText({ tone, className, children }: StatusTextProps) {
  return (
    <span className={classNames(className, tone && `text-${tone}`) || undefined}>{children}</span>
  );
}
