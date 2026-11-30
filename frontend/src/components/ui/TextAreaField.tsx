import type { Ref, TextareaHTMLAttributes } from 'react';
import FieldErrorText from './FieldErrorText';
import FieldLabel from './FieldLabel';
import { useFieldError } from './useFieldError';

export type TextAreaFieldProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  /** 入力欄のラベル */
  label: string;
  /** 入力欄の近くに出すエラー（なければ null・undefined） */
  error?: string | null;
  /** ラベルを画面に出さず、読み上げにだけ残すか（入力欄の例やアイコンで分かるとき） */
  hideLabel?: boolean;
  /** textarea の要素（高さを入力に合わせるときなど） */
  ref?: Ref<HTMLTextAreaElement>;
};

// ラベル付きの複数行の入力欄。ほかの props は textarea にそのまま渡す
export default function TextAreaField({
  label,
  error,
  hideLabel = false,
  id,
  'aria-describedby': describedBy,
  ...textareaProps
}: TextAreaFieldProps) {
  const { inputId, errorId, attributes } = useFieldError(id, error, describedBy);
  return (
    <div className="form-field">
      <FieldLabel htmlFor={inputId} label={label} visuallyHidden={hideLabel} />
      <textarea {...textareaProps} {...attributes} />
      <FieldErrorText id={errorId} error={error} />
    </div>
  );
}
