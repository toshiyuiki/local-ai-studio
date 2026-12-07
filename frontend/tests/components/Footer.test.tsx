import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Footer from '../../src/components/Footer';

describe('Footer', () => {
  it('コピーライトを「コンテンツ情報」のランドマークの中に出す', () => {
    render(<Footer />);

    expect(screen.getByRole('contentinfo')).toHaveTextContent('© Local AI Studio');
  });
});
