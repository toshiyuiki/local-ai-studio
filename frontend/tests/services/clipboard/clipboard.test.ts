import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClipboardError, copyText } from '../../../src/services/clipboard/clipboard';

/** navigator.clipboard を差し替える（undefined でクリップボードがない環境） */
function stubClipboard(clipboard: Partial<Clipboard> | undefined) {
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
}

describe('clipboard/copyText', () => {
  afterEach(() => {
    stubClipboard(undefined);
  });

  it('navigator.clipboard.writeText で写す', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard({ writeText });

    await copyText('abc');
    expect(writeText).toHaveBeenCalledWith('abc');
  });

  it('クリップボードがない（http の画面など）ときは ClipboardError', async () => {
    stubClipboard(undefined);

    await expect(copyText('abc')).rejects.toBeInstanceOf(ClipboardError);
  });

  it('写せない（権限がないなど）ときは ClipboardError', async () => {
    stubClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) });

    await expect(copyText('abc')).rejects.toBeInstanceOf(ClipboardError);
  });
});
