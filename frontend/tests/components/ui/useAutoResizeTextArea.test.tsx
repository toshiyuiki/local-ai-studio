import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAutoResizeTextArea } from '../../../src/components/ui/useAutoResizeTextArea';

// jsdom は高さを計算しないため、行の高さ 20px・上下の padding 2px ずつ・border なしとし、
// 中身の高さ（scrollHeight）は「行の数 × 20px + padding」にする
const LINE_HEIGHT = 20;
const PADDING = 4;

function TestTextArea({ value, maxRows = 3 }: { value: string; maxRows?: number }) {
  const ref = useAutoResizeTextArea(value, maxRows);
  return (
    <textarea
      ref={ref}
      aria-label="入力"
      rows={1}
      value={value}
      readOnly
      style={{ lineHeight: `${LINE_HEIGHT}px`, padding: '2px 0', border: '0' }}
    />
  );
}

describe('useAutoResizeTextArea', () => {
  beforeEach(() => {
    vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
      this: HTMLTextAreaElement,
    ) {
      return this.value.split('\n').length * LINE_HEIGHT + PADDING;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('行が増えると最大の行数まで伸ばし、それより多いときは高さを止めてスクロールする', () => {
    const { rerender } = render(<TestTextArea value="1 行" />);
    const textarea = screen.getByLabelText('入力');
    expect(textarea.style.height).toBe('24px');
    expect(textarea.style.overflowY).toBe('hidden');

    rerender(<TestTextArea value={'1\n2\n3'} />);
    expect(textarea.style.height).toBe('64px');
    expect(textarea.style.overflowY).toBe('hidden');

    rerender(<TestTextArea value={'1\n2\n3\n4\n5'} />);
    expect(textarea.style.height).toBe('64px');
    expect(textarea.style.overflowY).toBe('auto');
  });

  it('空になったら（送信のあと）1 行の高さに縮める', () => {
    const { rerender } = render(<TestTextArea value={'1\n2'} />);
    const textarea = screen.getByLabelText('入力');
    expect(textarea.style.height).toBe('44px');

    rerender(<TestTextArea value="" />);
    expect(textarea.style.height).toBe('24px');
  });

  it('最大の行数を変えられる', () => {
    render(<TestTextArea value={'1\n2\n3\n4\n5\n6'} maxRows={5} />);

    expect(screen.getByLabelText('入力').style.height).toBe('104px');
  });
});
