import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ImageSearchFormViewProps } from '../../../src/pages/image-search/ImageSearchFormView';
import { MODE_OPTIONS } from '../../../src/pages/image-search/imageSearchModel';
import ImageSearchView, {
  type ImageSearchViewProps,
} from '../../../src/pages/image-search/ImageSearchView';
import type { ImageSearchResultsViewProps } from '../../../src/pages/image-search/ImageSearchResultsView';

function formProps(overrides: Partial<ImageSearchFormViewProps> = {}): ImageSearchFormViewProps {
  return {
    libraryOptions: [
      { value: '1', label: '試しの画像' },
      { value: '2', label: '社内の資料' },
    ],
    libraryValue: '1',
    onLibraryChange: vi.fn(),
    modeOptions: MODE_OPTIONS,
    mode: 'character',
    onModeChange: vi.fn(),
    image: {
      accept: '.jpg,.jpeg,.png,.webp',
      previewUrl: null,
      name: null,
      error: null,
      onFilesSelected: vi.fn(),
    },
    canSearch: false,
    searching: false,
    onSubmit: vi.fn(),
    ...overrides,
  };
}

function resultsProps(
  overrides: Partial<ImageSearchResultsViewProps> = {},
): ImageSearchResultsViewProps {
  return {
    summary: {
      searched: '24 枚から探しました',
      nearDuplicates: 'ほぼ同じ（スコア 0.80 以上）：1 枚',
    },
    items: [
      {
        id: 7,
        rank: 1,
        name: 'chara_01.png',
        score: '0.950',
        isNearDuplicate: true,
        thumbnailUrl: '/api/projects/3/library-images/7/thumbnail',
      },
      {
        id: 8,
        rank: 2,
        name: 'b.png',
        score: '0.500',
        isNearDuplicate: false,
        thumbnailUrl: '/api/projects/3/library-images/8/thumbnail',
      },
    ],
    emptyMessage: null,
    onPreview: vi.fn(),
    ...overrides,
  };
}

function renderView(props: Partial<ImageSearchViewProps> = {}) {
  const viewProps: ImageSearchViewProps = {
    title: '画像検索',
    form: formProps(),
    formUnavailableMessage: '使える画像ライブラリがありません。管理者に連絡してください',
    searchError: null,
    results: null,
    preview: null,
    ...props,
  };
  render(<ImageSearchView {...viewProps} />);
  return viewProps;
}

describe('ImageSearchView', () => {
  it('見出しと、条件（ライブラリ・検索の種類と説明・画像・検索する）を出す', () => {
    renderView();

    expect(screen.getByRole('heading', { level: 1, name: '画像検索' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '画像ライブラリ' })).toHaveValue('1');
    expect(screen.getByRole('radio', { name: '同じキャラ' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '類似画像' })).not.toBeChecked();
    expect(
      screen.getByText('同じキャラクターが写っている画像を、近い順に探します'),
    ).toBeInTheDocument();
    expect(screen.getByText(/見た目がほぼ同じ画像/)).toBeInTheDocument();
    expect(screen.getByLabelText(/画像（JPEG・PNG・WebP、10MB まで）/)).toHaveAttribute(
      'accept',
      '.jpg,.jpeg,.png,.webp',
    );
    expect(screen.getByRole('button', { name: '検索する' })).toBeDisabled();
  });

  it('使える画像ライブラリがないときは、条件の欄を出さずに文言を出す', () => {
    renderView({ form: null });

    expect(
      screen.getByText('使える画像ライブラリがありません。管理者に連絡してください'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '検索する' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('ライブラリ・種類の変更、ファイルの選択・ドロップ、検索の操作を渡す', async () => {
    const user = userEvent.setup();
    const form = formProps({ canSearch: true });
    renderView({ form });

    await user.selectOptions(screen.getByRole('combobox', { name: '画像ライブラリ' }), '2');
    expect(form.onLibraryChange).toHaveBeenCalledWith('2');

    await user.click(screen.getByRole('radio', { name: '類似画像' }));
    expect(form.onModeChange).toHaveBeenCalledWith('similar');

    const file = new File(['a'], 'a.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText(/画像（JPEG・PNG・WebP、10MB まで）/), file);
    expect(form.image.onFilesSelected).toHaveBeenCalledWith([file]);

    const dropped = new File(['b'], 'b.webp');
    fireEvent.drop(screen.getByTestId('image-search-drop-zone'), {
      dataTransfer: { files: [dropped] },
    });
    expect(form.image.onFilesSelected).toHaveBeenLastCalledWith([dropped]);

    await user.click(screen.getByRole('button', { name: '検索する' }));
    expect(form.onSubmit).toHaveBeenCalled();
  });

  it('選んだ画像のプレビューと、画像の欄のエラーを出す', () => {
    renderView({
      form: formProps({
        image: {
          ...formProps().image,
          previewUrl: 'data:image/png;base64,AQID',
          name: 'query.png',
          error: '10MB までの画像を選んでください',
        },
      }),
    });

    expect(screen.getByRole('img', { name: '選んだ画像：query.png' })).toHaveAttribute(
      'src',
      'data:image/png;base64,AQID',
    );
    expect(screen.getByText('10MB までの画像を選んでください')).toBeInTheDocument();
    expect(screen.getByLabelText(/画像（JPEG・PNG・WebP、10MB まで）/)).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('検索中は「検索しています…」にして押せなくし、種類も切り替えられない', () => {
    renderView({ form: formProps({ canSearch: true, searching: true }) });

    expect(screen.getByRole('button', { name: '検索しています…' })).toBeDisabled();
    // disabled にはしない（矢印キーで切り替えたときにフォーカスが外れるため）。aria-disabled と見た目で示す
    const group = screen.getByRole('group', { name: '検索の種類' });
    expect(group).toHaveAttribute('aria-disabled', 'true');
    expect(group).toHaveClass('form-fieldset--disabled');
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).toBeEnabled();
      expect(radio).toHaveAttribute('aria-disabled', 'true');
    }
  });

  it('検索中でなければ、種類の選択肢に aria-disabled を付けない', () => {
    renderView({ form: formProps({ canSearch: true, searching: false }) });

    const group = screen.getByRole('group', { name: '検索の種類' });
    expect(group).not.toHaveAttribute('aria-disabled');
    expect(group).not.toHaveClass('form-fieldset--disabled');
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).not.toHaveAttribute('aria-disabled');
    }
  });

  it('検索のエラーを出す', () => {
    renderView({ searchError: '画像の特徴を作るサービスに接続できません' });

    expect(screen.getByRole('alert')).toHaveTextContent('画像の特徴を作るサービスに接続できません');
  });

  it('結果は、件数と、近い順に順位・名前・スコア・「ほぼ同じ」の印を出す', () => {
    renderView({ results: resultsProps() });

    expect(screen.getByText('24 枚から探しました')).toBeInTheDocument();
    expect(screen.getByText('ほぼ同じ（スコア 0.80 以上）：1 枚')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: '検索の結果' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('1 位');
    expect(items[0]).toHaveTextContent('chara_01.png');
    expect(items[0]).toHaveTextContent('スコア 0.950');
    expect(within(items[0]).getByText('ほぼ同じ')).toBeInTheDocument();
    expect(items[0]).toHaveClass('image-search-result--near-duplicate');
    expect(within(items[1]).queryByText('ほぼ同じ')).not.toBeInTheDocument();
    expect(items[1]).not.toHaveClass('image-search-result--near-duplicate');
    const thumbnail = within(items[0]).getByRole('img', { name: 'chara_01.png' });
    expect(thumbnail).toHaveAttribute('src', '/api/projects/3/library-images/7/thumbnail');
    expect(thumbnail).toHaveAttribute('loading', 'lazy');
  });

  it('サムネイルを押すと、その画像を渡す', async () => {
    const user = userEvent.setup();
    const results = resultsProps();
    renderView({ results });

    await user.click(screen.getByRole('button', { name: 'b.pngを大きく表示' }));

    expect(results.onPreview).toHaveBeenCalledWith(8);
  });

  it('結果がないときは文言を出す', () => {
    renderView({
      results: resultsProps({
        summary: { searched: '0 枚から探しました', nearDuplicates: null },
        items: [],
        emptyMessage: '登録された画像がありません',
      }),
    });

    expect(screen.getByText('登録された画像がありません')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: '検索の結果' })).not.toBeInTheDocument();
  });

  it('元の画像のダイアログに、問い合わせの画像と結果の画像を並べ、閉じられる', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderView({
      results: resultsProps(),
      preview: {
        name: 'b.png',
        originalUrl: '/api/projects/3/library-images/8/original',
        queryUrl: 'data:image/png;base64,AQID',
        onClose,
      },
    });

    const dialog = screen.getByRole('dialog', { name: 'b.png' });
    expect(within(dialog).getByRole('img', { name: '検索した画像' })).toHaveAttribute(
      'src',
      'data:image/png;base64,AQID',
    );
    expect(within(dialog).getByRole('img', { name: 'b.png' })).toHaveAttribute(
      'src',
      '/api/projects/3/library-images/8/original',
    );

    expect(within(dialog).getByRole('button', { name: '閉じる' })).toHaveClass('button--ghost');
    await user.click(within(dialog).getByRole('button', { name: '閉じる' }));
    expect(onClose).toHaveBeenCalled();
  });
});
