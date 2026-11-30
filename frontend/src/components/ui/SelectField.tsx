import type { SelectHTMLAttributes } from 'react';
import FieldErrorText from './FieldErrorText';
import FieldLabel from './FieldLabel';
import { useFieldError } from './useFieldError';

/** 選択肢 */
export type SelectOption = {
  value: string;
  label: string;
};

export type SelectFieldProps = SelectHTMLAttributes<HTMLSelectElement> & {
  /** 選択欄のラベル */
  label: string;
  /** 選択肢 */
  options: readonly SelectOption[];
  /** 入力欄の近くに出すエラー（なければ null・undefined） */
  error?: string | null;
  /** ラベルを画面に出さず、読み上げにだけ残すか（入力欄の例やアイコンで分かるとき） */
  hideLabel?: boolean;
};

// ラベル付きの選択欄。ほかの props は select にそのまま渡す
export default function SelectField({
  label,
  options,
  error,
  hideLabel = false,
  id,
  'aria-describedby': describedBy,
  ...selectProps
}: SelectFieldProps) {
  const { inputId, errorId, attributes } = useFieldError(id, error, describedBy);
  return (
    <div className="form-field">
      <FieldLabel htmlFor={inputId} label={label} visuallyHidden={hideLabel} />
      <select {...selectProps} {...attributes}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <FieldErrorText id={errorId} error={error} />
    </div>
  );
}
