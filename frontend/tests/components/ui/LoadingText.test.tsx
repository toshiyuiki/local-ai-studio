import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import LoadingText from '../../../src/components/ui/LoadingText';

describe('LoadingText', () => {
  it('「読み込み中…」を role="status" で出す', () => {
    render(<LoadingText />);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('読み込み中…');
    expect(status).not.toHaveAttribute('class');
  });

  it('クラスを付けられる', () => {
    render(<LoadingText className="app-status" />);

    expect(screen.getByRole('status')).toHaveClass('app-status');
  });
});
