import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ImageLibraryCreateDialogView from '../../../../src/pages/admin/image-libraries/ImageLibraryCreateDialogView';
import ImageLibraryDetailView, {
  type ImageLibraryDetailViewProps,
} from '../../../../src/pages/admin/image-libraries/ImageLibraryDetailView';
import ImageLibraryListView, {
  type ImageLibraryListViewProps,
} from '../../../../src/pages/admin/image-libraries/ImageLibraryListView';

// 画像ライブラリの一覧・追加・詳細の表示（ナレッジと同じ形。違う文言を中心に確かめる）

function renderList(props: Partial<ImageLibraryListViewProps> = {}) {
  const viewProps: ImageLibraryListViewProps = {
    status: null,
    rows: [
      {
        id: 1,
        name: 'キャラクター資料',
        imageCount: 24,
        projectCount: 1,
        status: '利用中',
        createdAt: '2026-11-25 10:00',
        detailPath: '/admin/image-libraries/1',
      },
    ],
    includeArchived: false,
    onIncludeArchivedChange: vi.fn(),
    onReload: vi.fn(),
    onAdd: vi.fn(),
    ...props,
  };
  render(
    <MemoryRouter>
      <ImageLibraryListView {...viewProps} />
    </MemoryRouter>,
  );
  return viewProps;
}

function renderDetail(props: Partial<ImageLibraryDetailViewProps> = {}) {
  const viewProps: ImageLibraryDetailViewProps = {
    status: null,
    onReload: vi.fn(),
    basic: {
      name: 'キャラクター資料',
      description: '説明',
      fieldErrors: {},
      canSave: false,
      saving: false,
      message: null,
      onNameChange: vi.fn(),
      onDescriptionChange: vi.fn(),
      onSave: vi.fn(),
    },
    archive: {
      archived: false,
      busy: false,
      message: null,
      onArchive: vi.fn(),
      onUnarchive: vi.fn(),
    },
    imagesSection: <section aria-label="画像の区画" />,
    confirm: null,
    ...props,
  };
  render(
    <MemoryRouter>
      <ImageLibraryDetailView {...viewProps} />
    </MemoryRouter>,
  );
  return viewProps;
}

describe('ImageLibraryListView', () => {
  it('列の見出し（画像数）と行を表示し、名称から詳細へのリンクを出す', async () => {
    const user = userEvent.setup();
    const props = renderList();

    expect(screen.getByRole('heading', { level: 1, name: '画像ライブラリ' })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: '画像ライブラリの一覧' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['名称', '画像数', '割り当てたプロジェクト数', '状態', '作成日時']);
    expect(within(table).getByRole('link', { name: 'キャラクター資料' })).toHaveAttribute(
      'href',
      '/admin/image-libraries/1',
    );

    await user.click(screen.getByRole('button', { name: '画像ライブラリを追加' }));
    expect(props.onAdd).toHaveBeenCalled();
  });

  it('行がないときは「画像ライブラリがありません」', () => {
    renderList({ rows: [] });
    expect(screen.getByText('画像ライブラリがありません')).toBeInTheDocument();
  });
});

describe('ImageLibraryCreateDialogView', () => {
  it('名称・説明の入力欄と、API のメッセージを出す', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <ImageLibraryCreateDialogView
        name=""
        description=""
        fieldErrors={{ name: '名称を入力してください' }}
        errorMessage="この画像ライブラリ名はすでに使われています"
        submitting={false}
        onNameChange={vi.fn()}
        onDescriptionChange={vi.fn()}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: '画像ライブラリを追加' });
    expect(within(dialog).getByText('この画像ライブラリ名はすでに使われています')).toBeVisible();
    expect(within(dialog).getByText('名称を入力してください')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: '追加する' }));
    expect(onSubmit).toHaveBeenCalled();
  });
});

describe('ImageLibraryDetailView', () => {
  it('基本の情報・画像・アーカイブの順に並べる', () => {
    renderDetail();

    expect(
      screen.getByRole('heading', { level: 1, name: '画像ライブラリの詳細' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '画像ライブラリの一覧へ戻る' })).toHaveAttribute(
      'href',
      '/admin/image-libraries',
    );
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      '基本の情報',
      'アーカイブ',
    ]);
    expect(screen.getByRole('region', { name: '画像の区画' })).toBeInTheDocument();
    expect(screen.getByLabelText('名称')).toHaveValue('キャラクター資料');
  });

  it('アーカイブ済みのときは、その旨と「アーカイブを解除する」を出す', async () => {
    const user = userEvent.setup();
    const props = renderDetail({
      archive: {
        archived: true,
        busy: false,
        message: null,
        onArchive: vi.fn(),
        onUnarchive: vi.fn(),
      },
    });

    expect(screen.getByText('この画像ライブラリはアーカイブされています')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'アーカイブを解除する' }));
    expect(props.archive?.onUnarchive).toHaveBeenCalled();
  });

  it('見つからないときは「画像ライブラリが見つかりません」と、一覧へのリンクを出す', () => {
    renderDetail({ status: { kind: 'notFound' }, basic: null, archive: null });

    expect(screen.getByText('画像ライブラリが見つかりません')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '画像ライブラリの一覧へ' })).toHaveAttribute(
      'href',
      '/admin/image-libraries',
    );
  });
});
