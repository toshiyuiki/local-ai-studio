import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ProjectListView, {
  type ProjectListViewProps,
} from '../../../../src/pages/admin/projects/ProjectListView';

function renderView(overrides: Partial<ProjectListViewProps> = {}) {
  const props: ProjectListViewProps = {
    status: null,
    rows: [
      {
        id: 1,
        name: 'サンプルプロジェクト',
        features: 'チャット・画像生成',
        memberCount: 3,
        status: '利用中',
        createdAt: '2026-11-13 10:00',
        detailPath: '/admin/projects/1',
      },
    ],
    includeArchived: false,
    onIncludeArchivedChange: vi.fn(),
    onReload: vi.fn(),
    onAdd: vi.fn(),
    ...overrides,
  };
  render(
    <MemoryRouter>
      <ProjectListView {...props} />
    </MemoryRouter>,
  );
  return { props, user: userEvent.setup() };
}

describe('ProjectListView', () => {
  it('一覧の列と行を表示し、名称は詳細へのリンク', () => {
    renderView();

    const table = screen.getByRole('table', { name: 'プロジェクトの一覧' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['名称', '有効な機能', 'メンバー数', '状態', '作成日時']);
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent(
      'サンプルプロジェクトチャット・画像生成3利用中2026-11-13 10:00',
    );
    expect(screen.getByRole('link', { name: 'サンプルプロジェクト' })).toHaveAttribute(
      'href',
      '/admin/projects/1',
    );
  });

  it('「アーカイブ済みも表示する」（既定は外す）を押すと、onIncludeArchivedChange が呼ばれる', async () => {
    const { props, user } = renderView();

    const checkbox = screen.getByRole('checkbox', { name: 'アーカイブ済みも表示する' });
    expect(checkbox).not.toBeChecked();
    await user.click(checkbox);

    expect(props.onIncludeArchivedChange).toHaveBeenCalledWith(true);
  });

  it('「プロジェクトを追加」で onAdd が呼ばれる。行がないときは文言を出す', async () => {
    const { props, user } = renderView({ rows: [] });

    expect(screen.getByText('プロジェクトがありません')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'プロジェクトを追加' }));
    expect(props.onAdd).toHaveBeenCalledTimes(1);
  });
});
