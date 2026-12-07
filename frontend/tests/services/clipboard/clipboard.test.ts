import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClipboardError, copyText } from '../../../src/services/clipboard/clipboard';

/** navigator.clipboard を差し替える（undefined でクリップボードがない環境） */
function stubClipboard(clipboard: Partial<Clipboard> | undefined) {
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
}

/** document.execCommand を差し替える（jsdom にはないため）。呼ばれたときの選んでいる文を記録する */
function stubExecCommand(result: boolean | Error) {
  const selected: string[] = [];
  const execCommand = vi.fn((command: string) => {
    const active = document.activeElement;
    if (active instanceof HTMLTextAreaElement) {
      selected.push(active.value.slice(active.selectionStart, active.selectionEnd));
    }
    if (result instanceof Error) throw result;
    return command === 'copy' && result;
  });
  Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
  return { execCommand, selected };
}

describe('clipboard/copyText', () => {
  let button: HTMLButtonElement;

  beforeEach(() => {
    // 押したボタンにフォーカスがある状態から写す
    button = document.createElement('button');
    document.body.appendChild(button);
    button.focus();
  });

  afterEach(() => {
    stubClipboard(undefined);
    Object.defineProperty(document, 'execCommand', { value: undefined, configurable: true });
    button.remove();
  });

  it('navigator.clipboard.writeText で写す（execCommand は使わない）', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard({ writeText });
    const { execCommand } = stubExecCommand(true);

    await copyText('abc');

    expect(writeText).toHaveBeenCalledWith('abc');
    expect(execCommand).not.toHaveBeenCalled();
  });

  it('writeText は、ほかの処理を待たずに呼ぶ（Safari は押した操作の直後でないと写させない）', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard({ writeText });

    void copyText('abc');

    expect(writeText).toHaveBeenCalledWith('abc');
  });

  it('クリップボードがない（http の画面）ときは、見えない入力欄の文を選んで execCommand で写し、フォーカスを戻す', async () => {
    stubClipboard(undefined);
    const { execCommand, selected } = stubExecCommand(true);

    await copyText('abc\ndef');

    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(selected).toEqual(['abc\ndef']);
    // 入力欄は取り除き、押したボタンにフォーカスを戻す
    expect(document.querySelector('textarea')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('writeText に失敗した（権限がないなど）ときも、execCommand で写す', async () => {
    stubClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) });
    const { execCommand } = stubExecCommand(true);

    await copyText('abc');

    expect(execCommand).toHaveBeenCalledWith('copy');
  });

  it.each([
    ['execCommand が false を返す', () => stubExecCommand(false)],
    ['execCommand が例外を出す', () => stubExecCommand(new Error('not allowed'))],
    ['execCommand がない', () => undefined],
  ])('クリップボードがなく、%s ときは ClipboardError', async (_, stub) => {
    stubClipboard(undefined);
    stub();

    await expect(copyText('abc')).rejects.toBeInstanceOf(ClipboardError);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('writeText にも execCommand にも失敗したときは ClipboardError（元のエラーを cause に持つ）', async () => {
    const denied = new Error('denied');
    stubClipboard({ writeText: vi.fn().mockRejectedValue(denied) });
    stubExecCommand(false);

    const error = await copyText('abc').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ClipboardError);
    expect((error as ClipboardError).cause).toBe(denied);
  });
});
