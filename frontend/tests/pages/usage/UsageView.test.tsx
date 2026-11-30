import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { UsageTableRow } from '../../../src/pages/usage/usageModel';
import UsageView, { type UsageViewProps } from '../../../src/pages/usage/UsageView';

const ROW: UsageTableRow = {
  key: '1-2',
  project: 'サンプルプロジェクト',
  user: '山田太郎（taro）',
  chat: '12',
  rag: '3',
  tokens: '入力 5,400 / 出力 2,100',
  images: '4 回（6 枚）',
};

const TOTAL: UsageTableRow = {
  key: 'total',
  project: '合計',
  user: '',
  chat: '1,200',
  rag: '3',
  tokens: '入力 5,400 / 出力 2,100',
  images: '4 回（6 枚）',
};

function selectFilter(value = '') {
  return {
    value,
    options: [
      { value: '', label: 'すべて' },
      { value: '1', label: '選択肢1' },
    ],
    onChange: vi.fn(),
  };
}

function periodFilter(): UsageViewProps['period'] {
  return {
    value: 'thisMonth',
    options: [
      { value: 'thisMonth', label: '今月' },
      { value: 'lastMonth', label: '先月' },
      { value: 'custom', label: '期間を指定' },
    ],
    onChange: vi.fn(),
    showDates: false,
    startDate: '',
    endDate: '',
    startDateError: null,
    endDateError: null,
    onStartDateChange: vi.fn(),
    onEndDateChange: vi.fn(),
  };
}

/** 管理者の画面の props で表示する（patch で変える） */
function renderView(patch: Partial<UsageViewProps> = {}) {
  const props: UsageViewProps = {
    title: '利用状況',
    period: periodFilter(),
    filters: { project: selectFilter(), user: selectFilter() },
    showUserColumn: true,
    note: 'トークン数は 2026-11-21 より前の分は数えていません',
    showResults: true,
    status: null,
    errorMessage: null,
    rows: [ROW],
    total: TOTAL,
    emptyMessage: 'この期間の利用はありません',
    reloading: false,
    onReload: vi.fn(),
    ...patch,
  };
  render(<UsageView {...props} />);
  return props;
}

/** 自分の画面の props */
const ACCOUNT_PATCH: Partial<UsageViewProps> = {
  title: '自分の利用状況',
  filters: null,
  showUserColumn: false,
};

/** 表の見出しの列 */
function headers(table: HTMLElement): (string | null)[] {
  return within(table)
    .getAllByRole('columnheader')
    .map((th) => th.textContent);
}

/** 行のセルの文字 */
function cells(row: HTMLElement): (string | null)[] {
  return within(row)
    .getAllByRole('cell')
    .map((td) => td.textContent);
}

describe('UsageView', () => {
  it('管理者の画面：期間・プロジェクト・ユーザーの絞り込みと、ユーザーの列を出す', () => {
    renderView();

    expect(screen.getByRole('heading', { name: '利用状況' })).toBeInTheDocument();
    const filters = screen.getByRole('group', { name: '絞り込み' });
    for (const label of ['期間', 'プロジェクト', 'ユーザー']) {
      expect(within(filters).getByLabelText(label)).toBeInTheDocument();
    }
    const table = screen.getByRole('table', { name: '利用状況の一覧' });
    expect(headers(table)).toEqual([
      'プロジェクト',
      'ユーザー',
      'チャット',
      'RAG',
      'トークン',
      '画像',
    ]);
    expect(cells(within(table).getAllByRole('row')[1])).toEqual([
      'サンプルプロジェクト',
      '山田太郎（taro）',
      '12',
      '3',
      '入力 5,400 / 出力 2,100',
      '4 回（6 枚）',
    ]);
  });

  it('自分の画面：プロジェクト・ユーザーの絞り込みとユーザーの列を出さない', () => {
    renderView(ACCOUNT_PATCH);

    expect(screen.getByRole('heading', { name: '自分の利用状況' })).toBeInTheDocument();
    const filters = screen.getByRole('group', { name: '絞り込み' });
    expect(within(filters).getByLabelText('期間')).toBeInTheDocument();
    expect(within(filters).queryByLabelText('プロジェクト')).not.toBeInTheDocument();
    expect(within(filters).queryByLabelText('ユーザー')).not.toBeInTheDocument();
    const table = screen.getByRole('table', { name: '利用状況の一覧' });
    expect(headers(table)).toEqual(['プロジェクト', 'チャット', 'RAG', 'トークン', '画像']);
    expect(within(table).queryByText('山田太郎（taro）')).not.toBeInTheDocument();
  });

  it('表の上に注記、表の下に合計の行を出す', () => {
    renderView();

    expect(
      screen.getByText('トークン数は 2026-11-21 より前の分は数えていません'),
    ).toBeInTheDocument();
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    const totalRow = rows[rows.length - 1];
    expect(totalRow.closest('tfoot')).not.toBeNull();
    // 「合計」は行の見出し（th）、ほかはセル
    expect(within(totalRow).getByRole('rowheader')).toHaveTextContent('合計');
    expect(cells(totalRow)).toEqual(['', '1,200', '3', '入力 5,400 / 出力 2,100', '4 回（6 枚）']);
  });

  it('行がないときは「この期間の利用はありません」を出し、合計の行を出さない', () => {
    renderView({ ...ACCOUNT_PATCH, rows: [], total: null });

    expect(screen.getByRole('cell', { name: 'この期間の利用はありません' })).toHaveAttribute(
      'colspan',
      '5',
    );
    expect(screen.queryByText('合計')).not.toBeInTheDocument();
  });

  it('期間・絞り込みを選ぶと onChange を呼ぶ', async () => {
    const props = renderView();
    const user = userEvent.setup();

    await user.selectOptions(screen.getByLabelText('期間'), 'lastMonth');
    await user.selectOptions(screen.getByLabelText('プロジェクト'), '1');
    await user.selectOptions(screen.getByLabelText('ユーザー'), '1');

    expect(props.period.onChange).toHaveBeenCalledWith('lastMonth');
    expect(props.filters?.project.onChange).toHaveBeenCalledWith('1');
    expect(props.filters?.user.onChange).toHaveBeenCalledWith('1');
  });

  it('「期間を指定」では日付の入力欄を出し、エラーがある間は注記・表・ボタンを出さない', () => {
    renderView({
      period: {
        ...periodFilter(),
        value: 'custom',
        showDates: true,
        startDate: '2026-11-02',
        endDate: '2026-11-01',
        endDateError: '終わりの日付は、始まりの日付と同じかあとにしてください',
      },
      showResults: false,
    });

    expect(screen.getByLabelText('始まりの日')).toHaveValue('2026-11-02');
    expect(screen.getByLabelText('終わりの日')).toHaveAttribute('aria-invalid', 'true');
    expect(
      screen.getByText('終わりの日付は、始まりの日付と同じかあとにしてください'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText(/トークン数は/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '再読み込み' })).not.toBeInTheDocument();
  });

  it('取得中は「読み込み中…」を出す', () => {
    renderView({ status: { kind: 'loading' } });

    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('最初の読み込みに失敗したときは、表の代わりにエラーを出す', () => {
    renderView({ status: { kind: 'error', message: 'この操作をする権限がありません' } });

    expect(screen.getByRole('alert')).toHaveTextContent('この操作をする権限がありません');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('再読み込みに失敗したときは、表を残してエラーを出す', () => {
    renderView({ errorMessage: '利用状況を読み込めませんでした（500）' });

    expect(screen.getByRole('alert')).toHaveTextContent('利用状況を読み込めませんでした（500）');
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('「再読み込み」を押すと onReload を呼ぶ', async () => {
    const props = renderView();

    await userEvent.click(screen.getByRole('button', { name: '再読み込み' }));

    expect(props.onReload).toHaveBeenCalledTimes(1);
  });

  it('再読み込みの読み込み中は「再読み込み」を押せない', () => {
    renderView({ reloading: true });

    expect(screen.getByRole('button', { name: '再読み込み' })).toBeDisabled();
  });
});
