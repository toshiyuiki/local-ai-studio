import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Icon from '../../../src/components/ui/Icon';
import { ICONS } from '../../../src/components/ui/icons';

describe('Icon', () => {
  it('読み上げない要素に、名前と線の SVG のアドレスを付ける', () => {
    const { container } = render(<Icon name="comic_bubble" />);

    const icon = container.querySelector('span');
    expect(icon).toHaveClass('icon');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(icon).toHaveAttribute('data-icon', 'comic_bubble');
    expect(icon?.style.getPropertyValue('--icon-url')).toBe(`url("${ICONS.comic_bubble.outline}")`);
  });

  it('filled のときは塗りの SVG を使い、className を足す', () => {
    const { container } = render(<Icon name="chat" filled className="extra" />);

    const icon = container.querySelector('span');
    expect(icon).toHaveClass('icon', 'extra');
    expect(icon?.style.getPropertyValue('--icon-url')).toBe(`url("${ICONS.chat.fill}")`);
  });

  it('線と塗りは別の SVG。塗りは左のメニューで使うアイコンにだけ用意する', () => {
    expect(ICONS.chat.outline).not.toBe(ICONS.chat.fill);
    expect(ICONS.comic_bubble).not.toHaveProperty('fill');
  });
});
