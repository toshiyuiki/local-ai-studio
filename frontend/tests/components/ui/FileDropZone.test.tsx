import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import FileDropZone from '../../../src/components/ui/FileDropZone';

const file = new File(['a'], 'a.png', { type: 'image/png' });

describe('FileDropZone', () => {
  it('ドラッグしている間は強調し、ドロップしたファイルを渡す', () => {
    const onFilesSelected = vi.fn();
    render(
      <FileDropZone testId="zone" onFilesSelected={onFilesSelected}>
        ここにドロップ
      </FileDropZone>,
    );
    const zone = screen.getByTestId('zone');
    expect(zone).toHaveTextContent('ここにドロップ');
    expect(zone).toHaveClass('drop-zone');
    expect(zone).not.toHaveClass('drop-zone--active');

    fireEvent.dragOver(zone);
    expect(zone).toHaveClass('drop-zone--active');
    fireEvent.dragLeave(zone);
    expect(zone).not.toHaveClass('drop-zone--active');

    fireEvent.dragOver(zone);
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    expect(zone).not.toHaveClass('drop-zone--active');
    expect(onFilesSelected).toHaveBeenCalledWith([file]);
  });

  it('disabled のときは強調せず、ドロップしても何もしない', () => {
    const onFilesSelected = vi.fn();
    render(
      <FileDropZone testId="zone" disabled onFilesSelected={onFilesSelected}>
        ここにドロップ
      </FileDropZone>,
    );
    const zone = screen.getByTestId('zone');

    fireEvent.dragOver(zone);
    expect(zone).not.toHaveClass('drop-zone--active');
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    expect(onFilesSelected).not.toHaveBeenCalled();
  });

  // preventDefault しないと、ブラウザがファイルを開いて画面を離れる（fireEvent は preventDefault されると false を返す）
  it.each([false, true])(
    'disabled が %s でも、ドラッグとドロップの既定の動作を止める',
    (disabled) => {
      render(
        <FileDropZone testId="zone" disabled={disabled} onFilesSelected={vi.fn()}>
          ここにドロップ
        </FileDropZone>,
      );
      const zone = screen.getByTestId('zone');

      expect(fireEvent.dragOver(zone)).toBe(false);
      expect(fireEvent.drop(zone, { dataTransfer: { files: [file] } })).toBe(false);
    },
  );
});
