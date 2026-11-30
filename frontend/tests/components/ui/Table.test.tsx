import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Table, { type TableColumn } from '../../../src/components/ui/Table';

type Row = { id: number; name: string };

const COLUMNS: TableColumn<Row>[] = [
  { key: 'id', header: 'ID', render: (row) => row.id },
  { key: 'name', header: '名前', render: (row) => <strong>{row.name}</strong> },
];

describe('Table', () => {
  it('見出しの列と行を表示する', () => {
    render(
      <Table
        label="一覧"
        columns={COLUMNS}
        rows={[
          { id: 1, name: '山田' },
          { id: 2, name: '佐藤' },
        ]}
        rowKey={(row) => row.id}
        emptyMessage="いません"
      />,
    );

    const table = screen.getByRole('table', { name: '一覧' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['ID', '名前']);
    const rows = within(table).getAllByRole('row');
    // 見出しの行 + 2行
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('1山田');
    expect(within(rows[2]).getByText('佐藤').tagName).toBe('STRONG');
    expect(screen.queryByText('いません')).not.toBeInTheDocument();
  });

  it('行がないときは、文言を表示する', () => {
    render(
      <Table
        label="一覧"
        columns={COLUMNS}
        rows={[]}
        rowKey={(row) => row.id}
        emptyMessage="いません"
      />,
    );

    expect(screen.getByRole('cell', { name: 'いません' })).toHaveAttribute('colspan', '2');
  });

  it('footer を渡すと、表の下（tfoot）に同じ列で1行を出す', () => {
    render(
      <Table
        label="一覧"
        columns={COLUMNS}
        rows={[{ id: 1, name: '山田' }]}
        rowKey={(row) => row.id}
        emptyMessage="いません"
        footer={{ id: 9, name: '合計' }}
      />,
    );

    const rows = screen.getAllByRole('row');
    // 見出しの行 + 1行 + 表の下の行
    expect(rows).toHaveLength(3);
    expect(rows[2].closest('tfoot')).not.toBeNull();
    expect(rows[2]).toHaveTextContent('9合計');
    // 最初のセルは行の見出し、ほかはセル
    expect(within(rows[2]).getByRole('rowheader')).toHaveTextContent('9');
    expect(within(rows[2]).getByRole('rowheader')).toHaveAttribute('scope', 'row');
    expect(
      within(rows[2])
        .getAllByRole('cell')
        .map((td) => td.textContent),
    ).toEqual(['合計']);
  });

  it('footer が null のときは、表の下の行を出さない', () => {
    const { container } = render(
      <Table
        label="一覧"
        columns={COLUMNS}
        rows={[]}
        rowKey={(row) => row.id}
        emptyMessage="いません"
        footer={null}
      />,
    );

    expect(container.querySelector('tfoot')).toBeNull();
  });
});
