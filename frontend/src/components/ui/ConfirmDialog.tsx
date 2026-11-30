import Button from './Button';
import Dialog from './Dialog';

export type ConfirmDialogProps = {
  /** 見出し */
  title: string;
  /** 確認の文言 */
  message: string;
  /** 実行するボタンの文言（「無効にする」など） */
  confirmLabel: string;
  /** 実行中か（ボタンを押せなくする） */
  busy?: boolean;
  /** 取り消せない・強い操作か（削除・アーカイブなど。実行するボタンを削除のボタンの見た目にする） */
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

// 確認のダイアログ（文言・実行するボタン・キャンセル）。開いたときは「キャンセル」に移る（誤操作を防ぐため）
export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  busy = false,
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Dialog title={title} onClose={onCancel}>
      <p>{message}</p>
      <div className="dialog__actions">
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          キャンセル
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
