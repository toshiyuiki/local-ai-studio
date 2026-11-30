import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import KnowledgeBaseListView, {
  type KnowledgeBaseListViewProps,
} from '../../../../src/pages/admin/knowledge-bases/KnowledgeBaseListView';

function renderView(props: Partial<KnowledgeBaseListViewProps> = {}) {
  const viewProps: KnowledgeBaseListViewProps = {
    status: null,
    rows: [
      {
        id: 1,
        name: '社内規程',
        documentCount: 3,
        projectCount: 2,
        status: '利用中',
        createdAt: '2026-11-19 10:00',
        detailPath: '/admin/knowledge-bases/1',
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
      <KnowledgeBaseListView {...viewProps} />
    </MemoryRouter>,
  );
  return viewProps;
}

describe('KnowledgeBaseListView', () => {
  it('列の見出しと行を表示し、名称から詳細へのリンクを出す', () => {
    renderView();

    const table = screen.getByRole('table', { name: 'ナレッジの一覧' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['名称', '文書数', '割り当てたプロジェクト数', '状態', '作成日時']);
    expect(within(table).getByRole('link', { name: '社内規程' })).toHaveAttribute(
      'href',
      '/admin/knowledge-bases/1',
    );
    const cells = within(table)
      .getAllByRole('cell')
      .map((td) => td.textContent);
    expect(cells).toEqual(['社内規程', '3', '2', '利用中', '2026-11-19 10:00']);
  });

  it('ナレッジがないときは「ナレッジがありません」', () => {
    renderView({ rows: [] });
    expect(screen.getByText('ナレッジがありません')).toBeInTheDocument();
  });

  it('「ナレッジを追加」・チェックボックスで props の関数を呼ぶ', async () => {
    const props = renderView();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'ナレッジを追加' }));
    await user.click(screen.getByRole('checkbox', { name: 'アーカイブ済みも表示する' }));

    expect(props.onAdd).toHaveBeenCalled();
    expect(props.onIncludeArchivedChange).toHaveBeenCalledWith(true);
  });

  it('読み込み中は表を出さない', () => {
    renderView({ status: { kind: 'loading' } });
    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
