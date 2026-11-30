import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ArchiveSectionView, {
  type ArchiveSectionViewProps,
} from '../../../src/pages/admin/ArchiveSectionView';

function props(overrides: Partial<ArchiveSectionViewProps> = {}): ArchiveSectionViewProps {
  return {
    headingId: 'test-archive-heading',
    archived: false,
    busy: false,
    message: null,
    onArchive: vi.fn(),
    onUnarchive: vi.fn(),
    ...overrides,
  };
}

describe('ArchiveSectionView', () => {
  it('見出し「アーカイブ」を区画の読み上げ名にする', () => {
    render(<ArchiveSectionView {...props()} />);

    const section = screen.getByRole('region', { name: 'アーカイブ' });
    expect(section).toHaveClass('admin-section');
    expect(screen.getByRole('heading', { name: 'アーカイブ' })).toHaveAttribute(
      'id',
      'test-archive-heading',
    );
  });

  it('アーカイブしていなければ「アーカイブする」（削除のボタンの見た目）', async () => {
    const onArchive = vi.fn();
    render(<ArchiveSectionView {...props({ onArchive })} />);

    const button = screen.getByRole('button', { name: 'アーカイブする' });
    expect(button).toHaveClass('button--danger');
    expect(screen.queryByRole('button', { name: 'アーカイブを解除する' })).toBeNull();
    await userEvent.setup().click(button);
    expect(onArchive).toHaveBeenCalledTimes(1);
  });

  it('アーカイブ済みなら「アーカイブを解除する」', async () => {
    const onUnarchive = vi.fn();
    render(<ArchiveSectionView {...props({ archived: true, onUnarchive })} />);

    const button = screen.getByRole('button', { name: 'アーカイブを解除する' });
    expect(button).not.toHaveClass('button--danger');
    await userEvent.setup().click(button);
    expect(onUnarchive).toHaveBeenCalledTimes(1);
  });

  it('送信中は押せず、メッセージを出す', () => {
    render(
      <ArchiveSectionView
        {...props({ busy: true, message: { kind: 'error', text: 'アーカイブできませんでした' } })}
      />,
    );

    expect(screen.getByRole('button', { name: 'アーカイブする' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('アーカイブできませんでした');
  });
});
