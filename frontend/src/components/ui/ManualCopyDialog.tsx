import { useEffect, useRef } from 'react';
import Button from './Button';
import Dialog from './Dialog';

export type ManualCopyDialogProps = {
  /** 写す文 */
  text: string;
  onClose: () => void;
};

// クリップボードに自動で写せなかったときに、手でコピーしてもらうダイアログ（18_screen_model3d.md の「8.」）。
// 写す文を読むだけの入力欄に出し、開いたとき・入力欄を押したときに、すべて選ぶ
export default function ManualCopyDialog({ text, onClose }: ManualCopyDialogProps) {
  const textRef = useRef<HTMLTextAreaElement>(null);
  // Dialog が入力欄に移ったあとに、すべて選ぶ（子の Dialog の処理が先に動く）
  useEffect(() => {
    textRef.current?.select();
  }, []);

  return (
    <Dialog title="手でコピーしてください" onClose={onClose}>
      <p>
        クリップボードに自動で写せませんでした。下の文はすべて選んであります。Ctrl+C（Mac は
        ⌘+C）でコピーしてください
      </p>
      <textarea
        ref={textRef}
        className="manual-copy-dialog__text"
        aria-label="コピーする文"
        readOnly
        rows={10}
        wrap="off"
        spellCheck={false}
        value={text}
        onClick={(e) => e.currentTarget.select()}
      />
      <div className="dialog__actions">
        <Button onClick={onClose}>閉じる</Button>
      </div>
    </Dialog>
  );
}
