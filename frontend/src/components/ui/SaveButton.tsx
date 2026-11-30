import Button from './Button';

export type SaveButtonProps = {
  /** 送信中か（文言を「保存中…」にする） */
  saving: boolean;
  /** 押せないか */
  disabled: boolean;
};

// フォームの「保存する」（主ボタン、type="submit"）。送信中は「保存中…」
export default function SaveButton({ saving, disabled }: SaveButtonProps) {
  return (
    <Button type="submit" variant="primary" disabled={disabled}>
      {saving ? '保存中…' : '保存する'}
    </Button>
  );
}
