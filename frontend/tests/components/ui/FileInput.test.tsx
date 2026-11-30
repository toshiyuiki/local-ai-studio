import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import FileInput from '../../../src/components/ui/FileInput';

describe('FileInput', () => {
  it('選んだファイルを選んだ順に渡し、同じファイルを続けて選べるよう値を消す', async () => {
    const onFilesSelected = vi.fn();
    render(
      <label>
        画像
        <FileInput accept=".png" multiple onFilesSelected={onFilesSelected} />
      </label>,
    );
    const input = screen.getByLabelText<HTMLInputElement>('画像');
    const files = [
      new File(['a'], 'a.png', { type: 'image/png' }),
      new File(['b'], 'b.png', { type: 'image/png' }),
    ];

    await userEvent.setup().upload(input, files);

    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('accept', '.png');
    expect(onFilesSelected).toHaveBeenCalledWith(files);
    expect(input.value).toBe('');
  });
});
