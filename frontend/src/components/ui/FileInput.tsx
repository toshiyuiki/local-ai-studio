import type { InputHTMLAttributes } from 'react';

export type FileInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'onChange' | 'value'
> & {
  /** ファイルを選んだとき（選んだ順） */
  onFilesSelected: (files: File[]) => void;
};

// ファイルを選ぶ欄。選んだあとに値を消し、同じファイルを続けて選べるようにする。
// ほかの props（id・accept・multiple・disabled など）は input にそのまま渡す
export default function FileInput({ onFilesSelected, ...inputProps }: FileInputProps) {
  return (
    <input
      type="file"
      {...inputProps}
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        // 同じファイルを続けて選べるように、選んだ値を消す
        e.target.value = '';
        onFilesSelected(files);
      }}
    />
  );
}
