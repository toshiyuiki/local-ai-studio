import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Message from '../../../src/components/ui/Message';

describe('Message', () => {
  it.each([
    ['error', 'alert', 'message--error', 'error'],
    ['info', 'status', 'message--info', 'info'],
    ['success', 'status', 'message--success', 'check_circle'],
  ] as const)(
    'kind="%s" のときは role="%s" で表示し、文言の前にアイコンを出す',
    (kind, role, className, iconName) => {
      render(<Message kind={kind}>メッセージ</Message>);

      const message = screen.getByRole(role);
      expect(message).toHaveTextContent('メッセージ');
      expect(message).toHaveClass('message', className);
      // アイコンは読み上げない
      const icon = message.querySelector('[data-icon]');
      expect(icon).toHaveAttribute('data-icon', iconName);
      expect(icon).toHaveAttribute('aria-hidden', 'true');
    },
  );
});
