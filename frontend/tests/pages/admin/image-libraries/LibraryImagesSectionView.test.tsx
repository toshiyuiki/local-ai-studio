import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import LibraryImagesSectionView, {
  type LibraryImagesSectionViewProps,
} from '../../../../src/pages/admin/image-libraries/LibraryImagesSectionView';
import type { LibraryImageItem } from '../../../../src/pages/admin/image-libraries/libraryImages';

const READY: LibraryImageItem = {
  id: 7,
  name: 'chara_01.png',
  sizeText: '1200×1600・512KB',
  statusText: null,
  statusTone: null,
  errorMessage: null,
  thumbnailUrl: '/api/admin/image-libraries/1/images/7/thumbnail',
  originalUrl: '/api/admin/image-libraries/1/images/7/original',
  canRetry: false,
};

const ERROR: LibraryImageItem = {
  id: 8,
  name: 'broken.png',
  sizeText: '20KB',
  statusText: 'エラー',
  statusTone: 'danger',
  errorMessage: '画像として読み込めませんでした',
  thumbnailUrl: null,
  originalUrl: '/api/admin/image-libraries/1/images/8/original',
  canRetry: true,
};

function renderView(props: Partial<LibraryImagesSectionViewProps> = {}) {
  const viewProps: LibraryImagesSectionViewProps = {
    status: null,
    summary: '2 枚（待機中 0・処理中 0・エラー 1）',
    items: [READY, ERROR],
    message: null,
    retrying: false,
    onReload: vi.fn(),
    onAdd: vi.fn(),
    onDelete: vi.fn(),
    onRetry: vi.fn(),
    onPreview: vi.fn(),
    preview: null,
    confirm: null,
    ...props,
  };
  render(<LibraryImagesSectionView {...viewProps} />);
  return viewProps;
}

describe('LibraryImagesSectionView', () => {
  it('件数と、サムネイルのグリッドを表示する', () => {
    renderView();

    expect(screen.getByText('2 枚（待機中 0・処理中 0・エラー 1）')).toBeInTheDocument();
    const items = within(screen.getByRole('list', { name: '画像の一覧' })).getAllByRole('listitem');
    expect(items).toHaveLength(2);

    // 完了：サムネイル（遅延読み込み）、名前（title で全体）、大きさ。状態は出さない
    const thumbnail = within(items[0]).getByRole('img', { name: 'chara_01.png' });
    expect(thumbnail).toHaveAttribute('src', '/api/admin/image-libraries/1/images/7/thumbnail');
    expect(thumbnail).toHaveAttribute('loading', 'lazy');
    expect(within(items[0]).getByTitle('chara_01.png')).toBeInTheDocument();
    expect(within(items[0]).getByText('1200×1600・512KB')).toBeInTheDocument();
    expect(within(items[0]).queryByRole('button', { name: 'chara_01.pngをやり直す' })).toBeNull();

    // エラー：サムネイルの代わりに状態の文字、エラーの理由、やり直す
    expect(within(items[1]).queryByRole('img')).toBeNull();
    expect(within(items[1]).getAllByText('エラー').length).toBeGreaterThan(0);
    // 状態の文字には色を付ける（03_ui_policy.md の「4.」）
    expect(
      within(items[1]).getByText('エラー', { selector: '.library-image__status span' }),
    ).toHaveClass('text-danger');
    expect(within(items[1]).getByText('画像として読み込めませんでした')).toBeInTheDocument();
    expect(within(items[1]).getByRole('button', { name: 'broken.pngをやり直す' })).toBeEnabled();
  });

  it('操作のボタンで、渡した関数を呼ぶ', async () => {
    const user = userEvent.setup();
    const props = renderView();

    await user.click(screen.getByRole('button', { name: '画像を追加' }));
    await user.click(screen.getByRole('button', { name: 'chara_01.pngを大きく表示' }));
    await user.click(screen.getByRole('button', { name: 'chara_01.pngを削除' }));
    await user.click(screen.getByRole('button', { name: 'broken.pngをやり直す' }));

    expect(props.onAdd).toHaveBeenCalled();
    expect(props.onPreview).toHaveBeenCalledWith(7);
    expect(props.onDelete).toHaveBeenCalledWith(7);
    expect(props.onRetry).toHaveBeenCalledWith(8);
  });

  it('やり直しを送っている間は「やり直す」を押せない', () => {
    renderView({ retrying: true });
    expect(screen.getByRole('button', { name: 'broken.pngをやり直す' })).toBeDisabled();
  });

  it('画像がないときは「画像がありません」', () => {
    renderView({ items: [], summary: '0 枚（待機中 0・処理中 0・エラー 0）' });
    expect(screen.getByText('画像がありません')).toBeInTheDocument();
  });

  it('読み込みのエラーを出す', () => {
    renderView({
      status: { kind: 'error', message: '画像の一覧を読み込めませんでした（500）' },
    });
    expect(screen.getByText('画像の一覧を読み込めませんでした（500）')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: '画像の一覧' })).toBeNull();
  });

  it('元の画像をダイアログで大きく表示する', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderView({ preview: { name: 'chara_01.png', src: READY.originalUrl, onClose } });

    const dialog = screen.getByRole('dialog', { name: 'chara_01.png' });
    expect(within(dialog).getByRole('img', { name: 'chara_01.png' })).toHaveAttribute(
      'src',
      '/api/admin/image-libraries/1/images/7/original',
    );
    expect(within(dialog).getByRole('button', { name: '閉じる' })).toHaveClass('button--ghost');
    await user.click(within(dialog).getByRole('button', { name: '閉じる' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('メッセージを出す', () => {
    renderView({ message: { kind: 'success', text: '3 枚を登録しました' } });
    expect(screen.getByText('3 枚を登録しました')).toBeInTheDocument();
  });
});
