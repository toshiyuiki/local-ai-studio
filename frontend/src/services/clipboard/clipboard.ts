// クリップボードへの写し（18_screen_model3d.md の「4.」。3D モデルの LLM 用の説明とエラーのメッセージのコピーで共通）

/** クリップボードに写せなかったときのエラー（API のエラーと見分けるため） */
export class ClipboardError extends Error {
  constructor(cause?: unknown) {
    super('クリップボードに写せませんでした', { cause });
    this.name = 'ClipboardError';
  }
}

/**
 * 文字列をクリップボードに写す（navigator.clipboard.writeText）。
 * @throws ClipboardError クリップボードを使えない（安全でない接続（http）、権限がないなど）とき
 */
export async function copyText(text: string): Promise<void> {
  // 安全でない接続（http）では navigator.clipboard がない
  if (typeof navigator === 'undefined' || !navigator.clipboard) {
    throw new ClipboardError();
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch (error) {
    throw new ClipboardError(error);
  }
}
