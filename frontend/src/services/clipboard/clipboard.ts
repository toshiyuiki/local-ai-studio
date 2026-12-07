// クリップボードへの写し（18_screen_model3d.md の「4.」「8.」。3D モデルの LLM 用の説明とエラーのメッセージのコピーで共通）

/** クリップボードに写せなかったときのエラー（呼び出し側は、手でコピーするダイアログを出す。18 の「8.」） */
export class ClipboardError extends Error {
  constructor(cause?: unknown) {
    super('クリップボードに写せませんでした', { cause });
    this.name = 'ClipboardError';
  }
}

/**
 * 画面に見えない textarea に文字を入れて選び、document.execCommand('copy') で写す。
 * 古い仕組みだが、安全でない接続（http）でも主なブラウザで動く。写したあとはフォーカスを元に戻す
 * @returns 写せたか
 */
function copyWithExecCommand(text: string): boolean {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;
  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  // 読むだけにして、スマートフォンでキーボードを出さない
  textarea.setAttribute('readonly', '');
  // 画面の外に置かず、見えなくする（画面の外だとスクロールが動くブラウザがあるため）
  Object.assign(textarea.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    width: '1px',
    height: '1px',
    opacity: '0',
    pointerEvents: 'none',
    // iOS は 16px より小さい入力欄にフォーカスを移すと画面を拡大するため
    fontSize: '16px',
  });
  document.body.appendChild(textarea);
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    // iOS は読むだけの入力欄に select() だけでは文を選ばないため、範囲でも選ぶ
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

/**
 * 文字列をクリップボードに写す。
 * navigator.clipboard.writeText があればそれで写し、ない（安全でない接続（http））・失敗したときは execCommand で写す。
 * Safari はボタンを押した操作の直後でないと書き込みを許さないため、押した処理の中で（ほかの await の前に）呼ぶ
 * @throws ClipboardError どちらでも写せないとき
 */
export async function copyText(text: string): Promise<void> {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  // writeText の失敗（execCommand でも写せなかったときに、ClipboardError の cause にする）
  let writeTextError: unknown;
  if (clipboard) {
    try {
      await clipboard.writeText(text);
      return;
    } catch (error) {
      writeTextError = error;
    }
  }
  if (copyWithExecCommand(text)) return;
  throw new ClipboardError(writeTextError);
}
