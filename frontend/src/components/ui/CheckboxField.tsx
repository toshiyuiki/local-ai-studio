import type { InputHTMLAttributes } from 'react';
import { classNames } from './classNames';

export type CheckboxFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  /** チェックボックスのラベル */
  label: string;
};

// ラベル付きのチェックボックス。ほかの props は input にそのまま渡す
export default function CheckboxField({ label, className, ...inputProps }: CheckboxFieldProps) {
  return (
    <label className={classNames('checkbox-field', className)}>
      <input type="checkbox" {...inputProps} />
      <span>{label}</span>
    </label>
  );
}
