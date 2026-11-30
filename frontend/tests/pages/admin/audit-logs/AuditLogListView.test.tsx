import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import AuditLogListView, {
  type AuditLogListViewProps,
  type AuditLogRow,
} from '../../../../src/pages/admin/audit-logs/AuditLogListView';

const ROW: AuditLogRow = {
  id: 120,
  createdAt: '2026-11-21 10:00:05',
  user: '管理者（admin）',
  action: 'プロジェクトの変更',
  project: 'サンプルプロジェクト',
  target: 'プロジェクト #1',
  detail: 'features: {image: true}',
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

function renderView(patch: Partial<AuditLogListViewProps> = {}) {
  const props: AuditLogListViewProps = {
    period: periodFilter(),
    user: selectFilter(),
    actionCategory: selectFilter(),
    project: selectFilter(),
    showResults: true,
    status: null,
    rows: [ROW],
    errorMessage: null,
    canLoadMore: false,
    loadingMore: false,
    onLoadMore: vi.fn(),
    reloading: false,
    onReload: vi.fn(),
    ...patch,
  };
  render(<AuditLogListView {...props} />);
  return props;
}

describe('AuditLogListView', () => {
  it('絞り込みと、操作ログの表を出す', () => {
    renderView();

    expect(screen.getByRole('heading', { name: '操作ログ' })).toBeInTheDocument();
    const filters = screen.getByRole('group', { name: '絞り込み' });
    for (const label of ['期間', 'ユーザー', '操作の種類', 'プロジェクト']) {
      expect(within(filters).getByLabelText(label)).toBeInTheDocument();
    }
    const table = screen.getByRole('table', { name: '操作ログの一覧' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['日時', 'ユーザー', '操作', 'プロジェクト', '対象', '内容']);
    expect(
      within(table)
        .getAllByRole('cell')
        .map((td) => td.textContent),
    ).toEqual([
      '2026-11-21 10:00:05',
      '管理者（admin）',
      'プロジェクトの変更',
      'サンプルプロジェクト',
      'プロジェクト #1',
      'features: {image: true}',
    ]);
    // 日付の入力欄は「期間を指定」のときだけ
    expect(screen.queryByLabelText('始まりの日')).not.toBeInTheDocument();
  });

  it('行がないときは「操作ログはありません」', () => {
    renderView({ rows: [] });
    expect(screen.getByText('操作ログはありません')).toBeInTheDocument();
  });

  it('「さらに読み込む」は canLoadMore のときだけ出し、押すと onLoadMore を呼ぶ', async () => {
    const props = renderView({ canLoadMore: true });

    await userEvent.click(screen.getByRole('button', { name: 'さらに読み込む' }));

    expect(props.onLoadMore).toHaveBeenCalled();
  });

  it('canLoadMore でないときは「さらに読み込む」を出さない', () => {
    renderView({ canLoadMore: false });
    expect(screen.queryByRole('button', { name: 'さらに読み込む' })).not.toBeInTheDocument();
  });

  it('読み込み中は「さらに読み込む」を押せない', () => {
    renderView({ canLoadMore: true, loadingMore: true });
    expect(screen.getByRole('button', { name: 'さらに読み込む' })).toBeDisabled();
  });

  it('再読み込みの間は「さらに読み込む」を押せない', () => {
    renderView({ canLoadMore: true, reloading: true });
    expect(screen.getByRole('button', { name: 'さらに読み込む' })).toBeDisabled();
  });

  it('「再読み込み」で onReload を呼ぶ', async () => {
    const props = renderView();
    await userEvent.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(props.onReload).toHaveBeenCalled();
  });

  it('取り直しの間は「再読み込み」を押せない', () => {
    renderView({ reloading: true });
    expect(screen.getByRole('button', { name: '再読み込み' })).toBeDisabled();
  });

  it('絞り込みを変えると、選んだ値で onChange を呼ぶ', async () => {
    const props = renderView();

    await userEvent.selectOptions(screen.getByLabelText('ユーザー'), '1');
    await userEvent.selectOptions(screen.getByLabelText('期間'), 'custom');

    expect(props.user.onChange).toHaveBeenCalledWith('1');
    expect(props.period.onChange).toHaveBeenCalledWith('custom');
  });

  it('「期間を指定」では日付の入力欄とエラーを出し、表は出さない（showResults が false）', () => {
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
    expect(screen.queryByRole('button', { name: '再読み込み' })).not.toBeInTheDocument();
  });

  it('取得中は「読み込み中…」を出す', () => {
    renderView({ status: { kind: 'loading' } });
    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');
  });

  it('最初の読み込みのエラーは、表の代わりに出す', () => {
    renderView({ status: { kind: 'error', message: '操作ログを読み込めませんでした（500）' } });
    expect(screen.getByRole('alert')).toHaveTextContent('操作ログを読み込めませんでした（500）');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('読み足しのエラーは、表を残して出す', () => {
    renderView({ errorMessage: '操作ログを読み込めませんでした（500）' });
    expect(screen.getByRole('alert')).toHaveTextContent('操作ログを読み込めませんでした（500）');
    expect(screen.getByRole('table')).toBeInTheDocument();
  });
});

/** 期間の絞り込みの既定の props（上書きして使う） */
function periodFilter(): AuditLogListViewProps['period'] {
  return {
    value: 'all',
    options: [
      { value: 'all', label: 'すべて' },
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
