export type LoadingTextProps = {
  /** 付けるクラス */
  className?: string;
};

// 読み込み中の文字（role="status" で読み上げる）
export default function LoadingText({ className }: LoadingTextProps) {
  return (
    <p className={className} role="status">
      読み込み中…
    </p>
  );
}
