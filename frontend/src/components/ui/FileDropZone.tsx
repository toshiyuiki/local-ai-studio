import { useState, type ReactNode } from 'react';

export type FileDropZoneProps = {
  /** ファイルをドロップしたとき（ドロップした順） */
  onFilesSelected: (files: File[]) => void;
  /** 受け付けないか（true の間は、ドラッグしても強調せず、ドロップしても何もしない） */
  disabled?: boolean;
  /** テストで探すための data-testid */
  testId?: string;
  /** 領域に出す文言 */
  children: ReactNode;
};

// ファイルのドラッグ＆ドロップの領域。ドラッグしているファイルが上にある間は強調する
export default function FileDropZone({
  onFilesSelected,
  disabled = false,
  testId,
  children,
}: FileDropZoneProps) {
  // ドラッグしているファイルが領域の上にあるか（表示のためだけの状態）
  const [dragOver, setDragOver] = useState(false);

  return (
    <div
      className={dragOver ? 'drop-zone drop-zone--active' : 'drop-zone'}
      data-testid={testId}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (disabled) return;
        onFilesSelected(Array.from(e.dataTransfer.files));
      }}
    >
      {children}
    </div>
  );
}
