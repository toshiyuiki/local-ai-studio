import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Button from '../../../src/components/ui/Button';
import { iconNames } from '../../helpers/icons';

describe('Button', () => {
  it('type を指定しなければ "button" になり、押すと onClick が呼ばれる', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>押す</Button>);

    const button = screen.getByRole('button', { name: '押す' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveClass('button');
    expect(button).not.toHaveClass('button--primary');

    await userEvent.setup().click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('variant="primary" で主ボタンの見た目になり、HTML の属性をそのまま渡せる', () => {
    render(
      <Button type="submit" variant="primary" disabled className="extra">
        送信
      </Button>,
    );

    const button = screen.getByRole('button', { name: '送信' });
    expect(button).toHaveAttribute('type', 'submit');
    expect(button).toHaveClass('button', 'button--primary', 'extra');
    expect(button).toBeDisabled();
  });

  it.each([
    ['ghost', 'button--ghost'],
    ['danger', 'button--danger'],
  ] as const)('variant="%s" で %s のクラスを付ける', (variant, className) => {
    render(<Button variant={variant}>ボタン</Button>);

    const button = screen.getByRole('button', { name: 'ボタン' });
    expect(button).toHaveClass('button', className);
    expect(button).not.toHaveClass('button--primary');
  });

  it('icon を渡すと、文言の前に読み上げないアイコンを出す（読み上げ名は文言だけ）', () => {
    render(<Button icon="refresh">再読み込み</Button>);

    const button = screen.getByRole('button', { name: '再読み込み' });
    const icon = button.firstElementChild;
    expect(icon).toHaveAttribute('data-icon', 'refresh');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(button).toHaveTextContent('再読み込み');
  });

  it('icon を渡さなければ、アイコンを出さない', () => {
    render(<Button>ボタン</Button>);

    expect(iconNames(screen.getByRole('button', { name: 'ボタン' }))).toEqual([]);
  });
});
