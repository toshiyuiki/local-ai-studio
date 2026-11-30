import type { InputHTMLAttributes } from 'react';
import FieldErrorText from './FieldErrorText';
import { useFieldError } from './useFieldError';

export type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  /** 入力欄のラベル */
  label: string;
  /** 入力欄の近くに出すエラー（なければ null・undefined） */
  error?: string | null;
};

// ラベル付きの入力欄。ほかの props は input にそのまま渡す
export default function TextField({
  label,
  error,
  id,
  'aria-describedby': describedBy,
  ...inputProps
}: TextFieldProps) {
  const { inputId, errorId, attributes } = useFieldError(id, error, describedBy);
  return (
    <div className="form-field">
      <label className="form-field__label" htmlFor={inputId}>
        {label}
      </label>
      <input {...inputProps} {...attributes} />
      <FieldErrorText id={errorId} error={error} />
    </div>
  );
}
