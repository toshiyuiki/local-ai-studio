import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import OptionalMessage from '../../../src/components/ui/OptionalMessage';

describe('OptionalMessage', () => {
  it('メッセージがあれば、種類に合わせて出す', () => {
    const { rerender } = render(
      <OptionalMessage message={{ kind: 'success', text: '保存しました' }} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('保存しました');
    expect(screen.getByRole('status')).toHaveClass('message--success');

    rerender(<OptionalMessage message={{ kind: 'error', text: '保存できませんでした' }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('保存できませんでした');
  });

  it('null のときは何も出さない', () => {
    const { container } = render(<OptionalMessage message={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
