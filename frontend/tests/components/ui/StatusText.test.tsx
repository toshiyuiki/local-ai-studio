import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import StatusText from '../../../src/components/ui/StatusText';

describe('StatusText', () => {
  it.each([
    ['warning', 'text-warning'],
    ['success', 'text-success'],
    ['danger', 'text-danger'],
  ] as const)('%s のときは %s のクラスで色を付ける', (tone, className) => {
    render(<StatusText tone={tone}>処理中</StatusText>);
    expect(screen.getByText('処理中')).toHaveClass(className);
  });

  it('色がない（null）ときはクラスを付けない。足すクラスはそのまま付ける', () => {
    const { rerender } = render(<StatusText tone={null}>取り消しました</StatusText>);
    expect(screen.getByText('取り消しました')).not.toHaveAttribute('class');

    rerender(
      <StatusText tone="danger" className="image-generation__status">
        失敗しました
      </StatusText>,
    );
    expect(screen.getByText('失敗しました')).toHaveClass('image-generation__status', 'text-danger');
  });
});
