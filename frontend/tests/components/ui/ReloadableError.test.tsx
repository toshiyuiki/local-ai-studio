import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ReloadableError from '../../../src/components/ui/ReloadableError';
import { iconNames } from '../../helpers/icons';

describe('ReloadableError', () => {
  it('エラーの文言と「再読み込み」のボタンを出し、押すと onReload が呼ばれる', async () => {
    const onReload = vi.fn();
    render(<ReloadableError message="読み込めませんでした（500）" onReload={onReload} />);

    expect(screen.getByRole('alert')).toHaveTextContent('読み込めませんでした（500）');
    const button = screen.getByRole('button', { name: '再読み込み' });
    expect(iconNames(button)).toEqual(['refresh']);

    await userEvent.setup().click(button);
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('外側の要素にクラスを付けられる', () => {
    const { container } = render(
      <ReloadableError className="app-status" message="エラー" onReload={() => {}} />,
    );

    expect(container.firstElementChild).toHaveClass('app-status');
  });
});
