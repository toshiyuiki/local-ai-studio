import type { ReactNode } from 'react';
import Button from './Button';
import Dialog from './Dialog';

export type ImagePreviewDialogProps = {
  /** 見出し（画像のファイル名） */
  title: string;
  onClose: () => void;
  /** 画像（と、その下の文字）。中身は呼び出し側が決める */
  children: ReactNode;
};

// 元の画像を大きく表示するダイアログ（画像ライブラリの管理画面・画像ライブラリの画面・画像検索で共通）。
// 中身の下に「閉じる」（控えめなボタン）を出す
export default function ImagePreviewDialog({ title, onClose, children }: ImagePreviewDialogProps) {
  return (
    <Dialog title={title} onClose={onClose}>
      {children}
      <div className="dialog__actions">
        <Button variant="ghost" onClick={onClose}>
          閉じる
        </Button>
      </div>
    </Dialog>
  );
}
