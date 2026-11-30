import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ImageLibrariesView, {
  type ImageLibrariesViewProps,
  type ImageLibrarySelectProps,
  type LibraryImagesProps,
} from '../../../src/pages/image-libraries/ImageLibrariesView';

function libraryProps(overrides: Partial<ImageLibrarySelectProps> = {}): ImageLibrarySelectProps {
  return {
    options: [
      { value: '1', label: '試しの画像' },
      { value: '2', label: '社内の資料' },
    ],
    value: '1',
    onChange: vi.fn(),
    description: null,
    ...overrides,
  };
}

function imagesProps(overrides: Partial<LibraryImagesProps> = {}): LibraryImagesProps {
  return {
    status: null,
    countText: '2 枚',
    items: [
      {
        id: 7,
        name: 'chara_01.png',
        sizeText: '1200×1600',
        thumbnailUrl: '/api/projects/3/library-images/7/thumbnail',
        originalUrl: '/api/projects/3/library-images/7/original',
      },
      {
        id: 8,
        name: 'とても長い名前の画像_0123456789.png',
        sizeText: '800×600',
        thumbnailUrl: '/api/projects/3/library-images/8/thumbnail',
        originalUrl: '/api/projects/3/library-images/8/original',
      },
    ],
    emptyMessage: '画像がありません',
    onReload: vi.fn(),
    onPreview: vi.fn(),
    ...overrides,
  };
}

function renderView(overrides: Partial<ImageLibrariesViewProps> = {}) {
  const props: ImageLibrariesViewProps = {
    title: '画像ライブラリ',
    library: libraryProps(),
    noLibraryMessage: '使える画像ライブラリがありません。管理者に連絡してください',
    images: imagesProps(),
    preview: null,
    ...overrides,
  };
  render(<ImageLibrariesView {...props} />);
  return props;
}

describe('ImageLibrariesView', () => {
  it('見出し・ライブラリの選択欄・件数・サムネイルのグリッドを出す', () => {
    renderView({ library: libraryProps({ description: '試しに登録した画像' }) });

    expect(screen.getByRole('heading', { level: 1, name: '画像ライブラリ' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '画像ライブラリ' })).toHaveValue('1');
    expect(screen.getByText('試しに登録した画像')).toBeInTheDocument();
    expect(screen.getByText('2 枚')).toBeInTheDocument();
    const items = within(screen.getByRole('list', { name: '画像の一覧' })).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    const thumbnail = within(items[0]).getByRole('img', { name: 'chara_01.png' });
    expect(thumbnail).toHaveAttribute('src', '/api/projects/3/library-images/7/thumbnail');
    expect(thumbnail).toHaveAttribute('loading', 'lazy');
    // 長い名前は省略して出し、title で全体を出す
    expect(within(items[1]).getByTitle('とても長い名前の画像_0123456789.png')).toBeInTheDocument();
  });

  it('見るだけの画面なので、登録・削除などのボタンは出さない', () => {
    renderView();

    expect(screen.queryByRole('button', { name: /追加|削除|やり直す|名前を変更/ })).toBeNull();
  });

  it('使える画像ライブラリがないときは、その旨だけを出す', () => {
    renderView({ library: null, images: null });

    expect(
      screen.getByText('使える画像ライブラリがありません。管理者に連絡してください'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('ライブラリを選ぶと onChange を呼ぶ', async () => {
    const props = renderView({ library: libraryProps({ value: '' }), images: null });
    const user = userEvent.setup();

    await user.selectOptions(screen.getByRole('combobox', { name: '画像ライブラリ' }), '2');
    expect(props.library?.onChange).toHaveBeenCalledWith('2');
  });

  it('サムネイルを押すと onPreview を呼ぶ', async () => {
    const props = renderView();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'chara_01.pngを大きく表示' }));
    expect(props.images?.onPreview).toHaveBeenCalledWith(7);
  });

  it('画像がないときは「画像がありません」', () => {
    renderView({ images: imagesProps({ countText: '0 枚', items: [] }) });

    expect(screen.getByText('0 枚')).toBeInTheDocument();
    expect(screen.getByText('画像がありません')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: '画像の一覧' })).toBeNull();
  });

  it('読み込み中は「読み込み中…」', () => {
    renderView({ images: imagesProps({ status: { kind: 'loading' } }) });

    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');
    expect(screen.queryByText('2 枚')).toBeNull();
  });

  it('404・403 はエラーだけを出し、再読み込みは出さない', () => {
    renderView({
      images: imagesProps({
        status: { kind: 'unavailable', message: 'この画像ライブラリは使えません' },
      }),
    });

    expect(screen.getByRole('alert')).toHaveTextContent('この画像ライブラリは使えません');
    expect(screen.queryByRole('button', { name: '再読み込み' })).toBeNull();
    expect(screen.queryByRole('list', { name: '画像の一覧' })).toBeNull();
  });

  it('そのほかのエラーは、文言と「再読み込み」を出す', async () => {
    const props = renderView({
      images: imagesProps({
        status: { kind: 'error', message: '画像の一覧を読み込めませんでした（500）' },
      }),
    });
    const user = userEvent.setup();

    expect(screen.getByRole('alert')).toHaveTextContent('画像の一覧を読み込めませんでした（500）');
    await user.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(props.images?.onReload).toHaveBeenCalled();
  });

  it('元の画像のダイアログに、名前・元の画像・大きさを出し、「閉じる」で onClose を呼ぶ', async () => {
    const onClose = vi.fn();
    renderView({
      preview: {
        name: 'chara_01.png',
        sizeText: '1200×1600',
        originalUrl: '/api/projects/3/library-images/7/original',
        onClose,
      },
    });
    const user = userEvent.setup();

    const dialog = screen.getByRole('dialog', { name: 'chara_01.png' });
    expect(within(dialog).getByRole('img', { name: 'chara_01.png' })).toHaveAttribute(
      'src',
      '/api/projects/3/library-images/7/original',
    );
    expect(within(dialog).getByText('1200×1600')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '閉じる' })).toHaveClass('button--ghost');
    await user.click(within(dialog).getByRole('button', { name: '閉じる' }));
    expect(onClose).toHaveBeenCalled();
  });
});
