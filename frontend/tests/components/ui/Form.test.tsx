import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Form from '../../../src/components/ui/Form';

describe('Form', () => {
  it('送信すると onSubmit が呼ばれ、ブラウザの入力の確認をしない（noValidate）', async () => {
    const onSubmit = vi.fn();
    render(
      <Form aria-label="テストのフォーム" className="admin-form" onSubmit={onSubmit}>
        <input name="name" required />
        <button type="submit">送信</button>
      </Form>,
    );

    const form = screen.getByRole('form', { name: 'テストのフォーム' });
    expect(form).toHaveAttribute('novalidate');
    expect(form).toHaveClass('admin-form');

    // 必須の入力欄が空でも、ブラウザの確認で止めずに onSubmit を呼ぶ
    await userEvent.setup().click(screen.getByRole('button', { name: '送信' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('送信のイベントの既定の動作（画面の読み込み直し）を止める', () => {
    render(
      <Form aria-label="テストのフォーム" onSubmit={() => {}}>
        <button type="submit">送信</button>
      </Form>,
    );

    const event = new Event('submit', { bubbles: true, cancelable: true });
    screen.getByRole('form', { name: 'テストのフォーム' }).dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
