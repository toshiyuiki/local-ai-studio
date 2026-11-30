import { useId } from 'react';

/** 入力欄に付ける属性（ラベルとの関連付けと、エラーの表示のため） */
export type FieldAttributes = {
  id: string;
  'aria-invalid'?: true;
  'aria-describedby'?: string;
};

/**
 * 入力欄の ID・エラーの ID と、入力欄に付ける属性（id・aria-invalid・aria-describedby）を作る。
 * エラーはラベルの外に出す（ラベルの文言に混ざらないように）。
 * TextField・SelectField・TextAreaField で共通に使う
 */
export function useFieldError(
  id: string | undefined,
  error: string | null | undefined,
  describedBy: string | undefined,
): { inputId: string; errorId: string; attributes: FieldAttributes } {
  const generatedId = useId();
  const inputId = id ?? `${generatedId}-input`;
  const errorId = `${generatedId}-error`;
  if (!error) {
    return {
      inputId,
      errorId,
      attributes: describedBy ? { id: inputId, 'aria-describedby': describedBy } : { id: inputId },
    };
  }
  return {
    inputId,
    errorId,
    attributes: {
      id: inputId,
      'aria-invalid': true,
      'aria-describedby': describedBy ? `${describedBy} ${errorId}` : errorId,
    },
  };
}
