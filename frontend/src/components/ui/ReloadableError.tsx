import Button from './Button';
import Message from './Message';

export type ReloadableErrorProps = {
  /** エラーの文言 */
  message: string;
  /** 「再読み込み」を押したとき */
  onReload: () => void;
  /** 外側の要素に付けるクラス */
  className?: string;
};

// 読み込みのエラーと「再読み込み」のボタン（画面・一覧の読み込みに失敗したとき）
export default function ReloadableError({ message, onReload, className }: ReloadableErrorProps) {
  return (
    <div className={className}>
      <Message kind="error">{message}</Message>
      <Button onClick={onReload} icon="refresh">
        再読み込み
      </Button>
    </div>
  );
}
