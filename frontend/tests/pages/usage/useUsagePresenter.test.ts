import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useUsagePresenter, type UsageScope } from '../../../src/pages/usage/useUsagePresenter';
import { fetchAdminProjects } from '../../../src/services/admin/projectsApi';
import { fetchUsers } from '../../../src/services/admin/usersApi';
import { customRange, lastMonthRange, thisMonthRange } from '../../../src/services/period/period';
import { fetchAdminUsage, fetchMyUsage } from '../../../src/services/usage/usageApi';
import { ADMIN_PROJECT, ADMIN_USER, ARCHIVED_PROJECT } from '../../helpers/adminFixtures';
import { createWrapper } from '../../helpers/queryClient';
import { EMPTY_USAGE_REPORT, USAGE_REPORT } from '../../helpers/usageFixtures';

vi.mock('../../../src/services/usage/usageApi', () => ({
  fetchAdminUsage: vi.fn(),
  fetchMyUsage: vi.fn(),
}));
vi.mock('../../../src/services/admin/usersApi', () => ({ fetchUsers: vi.fn() }));
vi.mock('../../../src/services/admin/projectsApi', () => ({ fetchAdminProjects: vi.fn() }));

async function renderLoaded(scope: UsageScope) {
  const { result } = renderHook(() => useUsagePresenter(scope), { wrapper: createWrapper() });
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useUsagePresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchAdminUsage).mockResolvedValue(USAGE_REPORT);
    vi.mocked(fetchMyUsage).mockResolvedValue(USAGE_REPORT);
    vi.mocked(fetchUsers).mockResolvedValue([ADMIN_USER]);
    vi.mocked(fetchAdminProjects).mockResolvedValue([ADMIN_PROJECT, ARCHIVED_PROJECT]);
  });

  it('管理者の画面：既定は今月で読み込み、表の行・合計の行を作る', async () => {
    const result = await renderLoaded('admin');

    expect(fetchAdminUsage).toHaveBeenCalledWith(thisMonthRange(new Date()));
    expect(fetchMyUsage).not.toHaveBeenCalled();
    const { viewProps } = result.current;
    expect(viewProps.title).toBe('利用状況');
    expect(viewProps.showUserColumn).toBe(true);
    expect(viewProps.showResults).toBe(true);
    expect(viewProps.note).toBe('トークン数は 2026-11-21 より前の分は数えていません');
    expect(viewProps.emptyMessage).toBe('この期間の利用はありません');
    expect(viewProps.rows).toEqual([
      {
        key: '1-2',
        project: 'サンプルプロジェクト',
        user: '山田太郎（taro）',
        chat: '12',
        rag: '3',
        tokens: '入力 5,400 / 出力 2,100',
        images: '4 回（6 枚）',
      },
    ]);
    expect(viewProps.total).toMatchObject({ project: '合計', tokens: '入力 5,400 / 出力 2,100' });
  });

  it('管理者の画面：期間・プロジェクト・ユーザーの選択肢（アーカイブ・無効も含む一覧）', async () => {
    const result = await renderLoaded('admin');
    await waitFor(() => expect(result.current.viewProps.filters?.project.options).toHaveLength(3));

    const { period, filters } = result.current.viewProps;
    expect(period.value).toBe('thisMonth');
    expect(period.options.map((option) => option.label)).toEqual(['今月', '先月', '期間を指定']);
    expect(period.showDates).toBe(false);
    expect(filters?.project.options.map((option) => option.label)).toEqual([
      'すべて',
      ADMIN_PROJECT.name,
      ARCHIVED_PROJECT.name,
    ]);
    expect(filters?.user.options).toEqual([
      { value: '', label: 'すべて' },
      { value: '2', label: '山田（yamada）' },
    ]);
  });

  it('自分の画面：自分の利用量を読み込み、絞り込み・ユーザーの列を出さない（管理者の API を呼ばない）', async () => {
    const result = await renderLoaded('account');

    expect(fetchMyUsage).toHaveBeenCalledWith(thisMonthRange(new Date()));
    expect(fetchAdminUsage).not.toHaveBeenCalled();
    expect(fetchUsers).not.toHaveBeenCalled();
    expect(fetchAdminProjects).not.toHaveBeenCalled();
    const { viewProps } = result.current;
    expect(viewProps.title).toBe('自分の利用状況');
    expect(viewProps.filters).toBeNull();
    expect(viewProps.showUserColumn).toBe(false);
    expect(viewProps.rows).toHaveLength(1);
  });

  it('プロジェクト・ユーザーを選ぶと、その絞り込みで読み込み直す', async () => {
    const result = await renderLoaded('admin');
    vi.mocked(fetchAdminUsage).mockResolvedValue(EMPTY_USAGE_REPORT);

    act(() => result.current.viewProps.filters?.project.onChange('1'));
    act(() => result.current.viewProps.filters?.user.onChange('2'));

    await waitFor(() =>
      expect(fetchAdminUsage).toHaveBeenLastCalledWith({
        ...thisMonthRange(new Date()),
        projectId: 1,
        userId: 2,
      }),
    );
    await waitFor(() => expect(result.current.viewProps.rows).toEqual([]));
    // 行がないときは、合計の行を出さない
    expect(result.current.viewProps.total).toBeNull();
  });

  it('先月を選ぶと、先月の from・to で読み込む', async () => {
    const result = await renderLoaded('account');

    act(() => result.current.viewProps.period.onChange('lastMonth'));

    await waitFor(() => expect(fetchMyUsage).toHaveBeenLastCalledWith(lastMonthRange(new Date())));
  });

  it('「期間を指定」では、今月の初めの日から今日までを入れ、日付を変えたら読み込み直す', async () => {
    const result = await renderLoaded('admin');

    act(() => result.current.viewProps.period.onChange('custom'));
    expect(result.current.viewProps.period.showDates).toBe(true);
    expect(result.current.viewProps.period.startDate).toMatch(/^\d{4}-\d{2}-01$/);

    act(() => {
      result.current.viewProps.period.onStartDateChange('2026-10-01');
      result.current.viewProps.period.onEndDateChange('2026-10-31');
    });

    const expected = customRange('2026-10-01', '2026-10-31');
    if (!expected.ok || !expected.range) throw new Error('期間を作れませんでした');
    await waitFor(() => expect(fetchAdminUsage).toHaveBeenLastCalledWith(expected.range));
  });

  it('期間の入力にエラーがあるときは、送らずに入力欄の近くにエラーを出す', async () => {
    const result = await renderLoaded('account');
    act(() => result.current.viewProps.period.onChange('custom'));
    await waitFor(() => expect(result.current.viewProps.status).toBeNull());
    const calls = vi.mocked(fetchMyUsage).mock.calls.length;

    // 2つの入力を1回の描画で変える（途中の正しい期間で読み込まないように）
    act(() => {
      result.current.viewProps.period.onStartDateChange('2026-11-02');
      result.current.viewProps.period.onEndDateChange('2026-11-01');
    });

    expect(result.current.viewProps.showResults).toBe(false);
    expect(result.current.viewProps.period.endDateError).toBe(
      '終わりの日付は、始まりの日付と同じかあとにしてください',
    );

    act(() => result.current.viewProps.period.onEndDateChange('2028-01-01'));
    expect(result.current.viewProps.period.endDateError).toBe('期間は 400 日以内にしてください');

    act(() => result.current.viewProps.period.onStartDateChange(''));
    expect(result.current.viewProps.period.startDateError).toBe('始まりの日付を入れてください');
    expect(fetchMyUsage).toHaveBeenCalledTimes(calls);
  });

  it('絞り込みの選択肢を読み込めないときは「すべて」だけにし、利用状況は表示する', async () => {
    vi.mocked(fetchUsers).mockRejectedValue(new ApiError(500, 'error', undefined));
    vi.mocked(fetchAdminProjects).mockRejectedValue(new ApiError(500, 'error', undefined));
    const result = await renderLoaded('admin');

    expect(result.current.viewProps.filters?.project.options).toEqual([
      { value: '', label: 'すべて' },
    ]);
    expect(result.current.viewProps.filters?.user.options).toEqual([
      { value: '', label: 'すべて' },
    ]);
    expect(result.current.viewProps.rows).toHaveLength(1);
  });

  it('読み込めないときはエラーを渡す（403 は権限がない旨）', async () => {
    vi.mocked(fetchAdminUsage).mockRejectedValue(new ApiError(403, 'forbidden', undefined));
    const { result } = renderHook(() => useUsagePresenter('admin'), {
      wrapper: createWrapper(),
    });

    await waitFor(() =>
      expect(result.current.viewProps.status).toEqual({
        kind: 'error',
        message: 'この操作をする権限がありません',
      }),
    );
  });

  it('自分の画面：403 は管理画面の文言にせず、利用者の画面の文言にする', async () => {
    // 自分の画面の API は 403 を返さないが、返ったときも管理画面用の文言を使わない
    vi.mocked(fetchMyUsage).mockRejectedValue(new ApiError(403, 'forbidden', undefined));
    const { result } = renderHook(() => useUsagePresenter('account'), {
      wrapper: createWrapper(),
    });

    await waitFor(() =>
      expect(result.current.viewProps.status).toEqual({
        kind: 'error',
        message: '利用状況を読み込めませんでした（403）',
      }),
    );
  });

  it.each([
    [new ApiError(500, 'error', undefined), '利用状況を読み込めませんでした（500）'],
    [new ApiError(422, 'error', undefined), '利用状況を読み込めませんでした（422）'],
    [new TypeError('failed'), '利用状況を読み込めませんでした（サーバーに接続できませんでした）'],
  ])('自分の画面：読み込めないときの文言は管理者の画面と同じ（%s）', async (error, message) => {
    vi.mocked(fetchMyUsage).mockRejectedValue(error);
    vi.mocked(fetchAdminUsage).mockRejectedValue(error);
    const account = renderHook(() => useUsagePresenter('account'), {
      wrapper: createWrapper(),
    });
    const admin = renderHook(() => useUsagePresenter('admin'), { wrapper: createWrapper() });

    await waitFor(() =>
      expect(account.result.current.viewProps.status).toEqual({ kind: 'error', message }),
    );
    await waitFor(() =>
      expect(admin.result.current.viewProps.status).toEqual({ kind: 'error', message }),
    );
  });

  it('「再読み込み」で取り直し、失敗したときは表を残してエラーを渡す', async () => {
    const result = await renderLoaded('account');
    vi.mocked(fetchMyUsage).mockRejectedValue(new TypeError('failed'));

    act(() => result.current.viewProps.onReload());

    await waitFor(() =>
      expect(result.current.viewProps.errorMessage).toBe(
        '利用状況を読み込めませんでした（サーバーに接続できませんでした）',
      ),
    );
    expect(fetchMyUsage).toHaveBeenCalledTimes(2);
    expect(result.current.viewProps.status).toBeNull();
    expect(result.current.viewProps.rows).toHaveLength(1);
  });
});
