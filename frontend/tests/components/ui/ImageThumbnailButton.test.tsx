import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ImageThumbnailButton from '../../../src/components/ui/ImageThumbnailButton';

describe('ImageThumbnailButton', () => {
  it('サムネイルを「○○を大きく表示」のボタンで出し、押すと onClick が呼ばれる', async () => {
    const onClick = vi.fn();
    render(
      <ImageThumbnailButton
        name="cat.png"
        src="/thumbnail/1"
        onClick={onClick}
        className="library-image__thumbnail-button"
        imageClassName="library-image__thumbnail"
      />,
    );

    const button = screen.getByRole('button', { name: 'cat.pngを大きく表示' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveClass('library-image__thumbnail-button');
    const image = screen.getByRole('img', { name: 'cat.png' });
    expect(image).toHaveAttribute('src', '/thumbnail/1');
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveClass('library-image__thumbnail');

    await userEvent.setup().click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
