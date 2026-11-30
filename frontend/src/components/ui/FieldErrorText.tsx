type Props = {
  /** 入力欄の aria-describedby から参照する ID */
  id: string;
  /** エラーのメッセージ（なければ何も出さない） */
  error: string | null | undefined;
};

// 入力欄の下に出すエラー
export default function FieldErrorText({ id, error }: Props) {
  if (!error) return null;
  return (
    <span id={id} className="form-field__error">
      {error}
    </span>
  );
}
