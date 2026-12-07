import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import Model3dDetailView, {
  type Model3dDetailItem,
  type Model3dDetailViewProps,
} from '../../../src/pages/model3d/Model3dDetailView';
import Model3dListView, {
  type Model3dCard,
  type Model3dListViewProps,
} from '../../../src/pages/model3d/Model3dListView';
import Model3dScriptFormView, {
  type Model3dScriptFormViewProps,
} from '../../../src/pages/model3d/Model3dScriptFormView';
import { MUG_SCRIPT } from '../../helpers/model3dFixtures';
import { iconNames } from '../../helpers/icons';

// 3D 表示は three.js を使うので、ここでは中身を出さない部品に差し替える（部品のテストは components/model3d-viewer）
vi.mock('../../../src/components/model3d-viewer/Model3dViewer', () => ({
  default: ({ glbUrl }: { glbUrl: string }) => <div data-testid="viewer">{glbUrl}</div>,
}));

function formProps(
  overrides: Partial<Model3dScriptFormViewProps> = {},
): Model3dScriptFormViewProps {
  return {
    help: '使い方の説明',
    notice: null,
    values: { title: '', script: '' },
    errors: { title: null, script: null },
    scriptLength: '0 / 20,000 文字',
    submitting: false,
    copyingGuide: false,
    scriptError: null,
    sendError: null,
    scrollRequest: 0,
    onTitleChange: vi.fn(),
    onScriptChange: vi.fn(),
    onSubmit: vi.fn(),
    onCopyGuide: vi.fn(),
    onCopyScriptError: vi.fn(),
    manualCopyText: null,
    onManualCopyClose: vi.fn(),
    ...overrides,
  };
}

const ITEM: Model3dDetailItem = {
  title: 'マグカップ',
  glbUrl: '/api/projects/1/model3d-items/12/glb',
  viewerLabel: 'マグカップの 3D 表示',
  previewUrl: '/api/projects/1/model3d-items/12/preview',
  previewAlt: 'マグカップのプレビュー',
  stats: '11.6 × 8.0 × 10.0 cm / 頂点 410 / 面 820 / 16ms',
  createdAt: '2026-12-03 19:00',
  componentsWarning: null,
  warnings: [],
  downloads: [
    { label: 'GLB をダウンロード', href: '/api/glb', fileName: 'マグカップ.glb' },
    { label: 'STL をダウンロード', href: '/api/stl', fileName: 'マグカップ.stl' },
  ],
  script: MUG_SCRIPT,
};

function detailProps(overrides: Partial<Model3dDetailViewProps> = {}): Model3dDetailViewProps {
  return {
    status: null,
    item: ITEM,
    rename: null,
    message: null,
    confirm: null,
    deleting: false,
    onReload: vi.fn(),
    onRenameStart: vi.fn(),
    onRenameChange: vi.fn(),
    onRenameSave: vi.fn(),
    onRenameCancel: vi.fn(),
    onCopyToForm: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  };
}

const CARD: Model3dCard = {
  id: 12,
  title: 'マグカップ',
  createdAt: '2026-12-03 19:00',
  previewUrl: '/api/projects/1/model3d-items/12/preview',
  to: '/projects/1/model3d/12',
  selected: false,
  hasWarning: false,
};

function listProps(overrides: Partial<Model3dListViewProps> = {}): Model3dListViewProps {
  return {
    status: null,
    items: [CARD],
    emptyMessage: 'まだ 3D モデルを作っていません',
    onReload: vi.fn(),
    ...overrides,
  };
}

describe('Model3dScriptFormView', () => {
  it('入力で props の関数を呼び、「作る」で送る', async () => {
    const props = formProps();
    render(<Model3dScriptFormView {...props} />);

    await userEvent.type(screen.getByLabelText('名前'), 'a');
    await userEvent.type(screen.getByLabelText('台本'), 'b');
    await userEvent.click(screen.getByRole('button', { name: '作る' }));

    expect(props.onTitleChange).toHaveBeenCalledWith('a');
    expect(props.onScriptChange).toHaveBeenCalledWith('b');
    expect(props.onSubmit).toHaveBeenCalled();
    expect(screen.getByText('0 / 20,000 文字')).toBeInTheDocument();
    expect(screen.getByLabelText('台本')).toHaveAttribute('wrap', 'off');
  });

  it('確認の理由を項目の近くに出す', () => {
    render(
      <Model3dScriptFormView
        {...formProps({ errors: { title: '名前のエラー', script: '台本を入力してください' } })}
      />,
    );

    expect(screen.getByLabelText('名前')).toHaveAccessibleDescription('名前のエラー');
    expect(screen.getByLabelText('台本')).toHaveAccessibleDescription('台本を入力してください');
  });

  it('作っている間は「作っています…」にして押せない', () => {
    render(<Model3dScriptFormView {...formProps({ submitting: true })} />);

    expect(screen.getByRole('button', { name: '作っています…' })).toBeDisabled();
  });

  it('台本のエラー（400）には「コピー」を置く。そのほかのエラーはエラーのメッセージ', async () => {
    const props = formProps({ scriptError: '台本にエラーがあります：line 2', sendError: null });
    const { rerender } = render(<Model3dScriptFormView {...props} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('台本にエラーがあります：line 2');
    expect(iconNames(alert)).toEqual(['warning']);
    await userEvent.click(screen.getByRole('button', { name: 'コピー' }));
    expect(props.onCopyScriptError).toHaveBeenCalled();

    rerender(
      <Model3dScriptFormView
        {...formProps({ sendError: '3D モデルを作るサービスに接続できません' })}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('3D モデルを作るサービスに接続できません');
    expect(screen.queryByRole('button', { name: 'コピー' })).not.toBeInTheDocument();
  });

  it('「LLM 用の説明をコピー」と、お知らせ', async () => {
    const props = formProps({ notice: { kind: 'info', text: 'LLM 用の説明をコピーしました' } });
    const { rerender } = render(<Model3dScriptFormView {...props} />);

    await userEvent.click(screen.getByRole('button', { name: 'LLM 用の説明をコピー' }));
    expect(props.onCopyGuide).toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('LLM 用の説明をコピーしました');

    rerender(<Model3dScriptFormView {...formProps({ copyingGuide: true })} />);
    expect(screen.getByRole('button', { name: 'LLM 用の説明をコピー' })).toBeDisabled();
  });

  it('写せなかった文があるときは、手でコピーするダイアログを出す', async () => {
    const props = formProps({ manualCopyText: '# Forma の説明' });
    const { rerender } = render(<Model3dScriptFormView {...props} />);

    expect(screen.getByRole('dialog', { name: '手でコピーしてください' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'コピーする文' })).toHaveValue('# Forma の説明');
    await userEvent.click(screen.getByRole('button', { name: '閉じる' }));
    expect(props.onManualCopyClose).toHaveBeenCalled();

    rerender(<Model3dScriptFormView {...formProps()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Model3dDetailView', () => {
  it('3D 表示・プレビュー・名前・数値・ダウンロード・台本を出す', () => {
    render(<Model3dDetailView {...detailProps()} />);

    expect(screen.getByTestId('viewer')).toHaveTextContent('/api/projects/1/model3d-items/12/glb');
    const preview = screen.getByRole('img', { name: 'マグカップのプレビュー' });
    expect(preview).toHaveAttribute('src', '/api/projects/1/model3d-items/12/preview');
    expect(preview.closest('a')).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('heading', { name: 'マグカップ' })).toBeInTheDocument();
    expect(screen.getByText('11.6 × 8.0 × 10.0 cm / 頂点 410 / 面 820 / 16ms')).toBeInTheDocument();
    expect(screen.getByText('作った日時 2026-12-03 19:00')).toBeInTheDocument();

    const glb = screen.getByRole('link', { name: 'GLB をダウンロード' });
    expect(glb).toHaveAttribute('href', '/api/glb');
    expect(glb).toHaveAttribute('download', 'マグカップ.glb');
    expect(screen.getByRole('link', { name: 'STL をダウンロード' })).toHaveAttribute(
      'download',
      'マグカップ.stl',
    );
    expect(screen.getByText('台本を見る')).toBeInTheDocument();
    expect(screen.getByText(/mug = cyl/)).toBeInTheDocument();
    // 知らせがないときは出さない
    expect(screen.queryByText('Forma の注意')).not.toBeInTheDocument();
  });

  it('部品の数の知らせと Forma の注意（英文のまま）', () => {
    render(
      <Model3dDetailView
        {...detailProps({
          item: {
            ...ITEM,
            componentsWarning: '部品が 21 個に分かれています。',
            warnings: ['thin wall'],
          },
        })}
      />,
    );

    expect(screen.getByText('部品が 21 個に分かれています。')).toBeInTheDocument();
    expect(screen.getByText('Forma の注意')).toBeInTheDocument();
    expect(screen.getByText('thin wall')).toHaveAttribute('lang', 'en');
  });

  it('操作で props の関数を呼ぶ', async () => {
    const props = detailProps();
    render(<Model3dDetailView {...props} />);

    await userEvent.click(screen.getByRole('button', { name: '名前を変える' }));
    await userEvent.click(screen.getByRole('button', { name: '台本を入力欄に写す' }));
    await userEvent.click(screen.getByRole('button', { name: '削除' }));

    expect(props.onRenameStart).toHaveBeenCalled();
    expect(props.onCopyToForm).toHaveBeenCalled();
    expect(props.onDelete).toHaveBeenCalled();
  });

  it('名前の変更の入力欄（保存・キャンセル・エラー）', async () => {
    const props = detailProps({ rename: { value: 'マグ', error: '名前のエラー', saving: false } });
    render(<Model3dDetailView {...props} />);

    const input = screen.getByLabelText('3D モデルの名前');
    expect(input).toHaveValue('マグ');
    expect(input).toHaveAccessibleDescription('名前のエラー');
    await userEvent.type(input, 'x');
    await userEvent.click(screen.getByRole('button', { name: '保存する' }));
    await userEvent.click(screen.getByRole('button', { name: 'キャンセル' }));

    expect(props.onRenameChange).toHaveBeenCalledWith('マグx');
    expect(props.onRenameSave).toHaveBeenCalled();
    expect(props.onRenameCancel).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '名前を変える' })).not.toBeInTheDocument();
  });

  it('404 は「3D モデルが見つかりません」', () => {
    render(
      <Model3dDetailView
        {...detailProps({
          status: { kind: 'notFound', message: '3D モデルが見つかりません' },
          item: null,
        })}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('3D モデルが見つかりません');
    expect(screen.queryByRole('button', { name: '再読み込み' })).not.toBeInTheDocument();
  });

  it('確認のダイアログを出す', async () => {
    const onConfirm = vi.fn();
    render(
      <Model3dDetailView
        {...detailProps({
          confirm: {
            title: '3D モデルを削除する',
            message: 'この 3D モデルを削除します',
            confirmLabel: '削除する',
            danger: true,
            onConfirm,
            onCancel: vi.fn(),
          },
        })}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('この 3D モデルを削除します');
    await userEvent.click(within(dialog).getByRole('button', { name: '削除する' }));
    expect(onConfirm).toHaveBeenCalled();
  });
});

describe('Model3dListView', () => {
  function renderList(props: Model3dListViewProps) {
    return render(
      <MemoryRouter>
        <Model3dListView {...props} />
      </MemoryRouter>,
    );
  }

  it('カードで詳細を開く。開いているカードに印、部品が分かれているカードに警告の印', () => {
    renderList(
      listProps({
        items: [
          { ...CARD, id: 13, title: '机', to: '/projects/1/model3d/13', hasWarning: true },
          { ...CARD, selected: true },
        ],
      }),
    );

    const cards = screen.getAllByRole('link');
    expect(cards.map((card) => card.getAttribute('href'))).toEqual([
      '/projects/1/model3d/13',
      '/projects/1/model3d/12',
    ]);
    expect(cards[0]).toHaveTextContent('部品が分かれています');
    expect(iconNames(cards[0])).toEqual(['warning']);
    expect(cards[0]).not.toHaveAttribute('aria-current');
    expect(cards[1]).toHaveAttribute('aria-current', 'true');
    expect(cards[1]).toHaveClass('model3d-card--selected');
    expect(iconNames(cards[1])).toEqual([]);
    const image = cards[1].querySelector('img');
    expect(image).toHaveAttribute('src', '/api/projects/1/model3d-items/12/preview');
    expect(image).toHaveAttribute('loading', 'lazy');
  });

  it('ないときの文言', () => {
    renderList(listProps({ items: [] }));

    expect(screen.getByText('まだ 3D モデルを作っていません')).toBeInTheDocument();
  });

  it('読み込めないときは、文言と再読み込み', async () => {
    const props = listProps({ status: { kind: 'error', message: '読み込めませんでした' } });
    renderList(props);

    await userEvent.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(props.onReload).toHaveBeenCalled();
  });
});
