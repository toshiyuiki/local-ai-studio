import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import LoadingText from '../../../src/components/ui/LoadingText';

describe('LoadingText', () => {
  it('回る輪を出し、「読み込み中…」は role="status" の中で読み上げにだけ残す', () => {
    render(<LoadingText />);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('読み込み中…');
    expect(status).toHaveClass('loading-text');
    // 文字は画面に出さない（読み上げだけ）
    expect(screen.getByText('読み込み中…')).toHaveClass('visually-hidden');
    // 輪は読み上げない
    const spinner = status.querySelector('.loading-text__spinner');
    expect(spinner).toHaveAttribute('aria-hidden', 'true');
  });

  it('クラスを付けられる', () => {
    render(<LoadingText className="app-status" />);

    const status = screen.getByRole('status');
    expect(status).toHaveClass('loading-text');
    expect(status).toHaveClass('app-status');
  });
});
