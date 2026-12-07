import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useAuditLogListPresenter } from '../../../../src/pages/admin/audit-logs/useAuditLogListPresenter';
import { fetchAuditLogs } from '../../../../src/services/admin/auditLogsApi';
import { fetchAdminProjects } from '../../../../src/services/admin/projectsApi';
import { fetchUsers } from '../../../../src/services/admin/usersApi';
import { customRange, thisMonthRange } from '../../../../src/services/period/period';
import { ADMIN_PROJECT, ADMIN_USER, ARCHIVED_PROJECT } from '../../../helpers/adminFixtures';
import { AUDIT_LOG, auditLog, auditLogs } from '../../../helpers/auditFixtures';
import { createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/auditLogsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/services/admin/auditLogsApi')>()),
  fetchAuditLogs: vi.fn(),
}));
vi.mock('../../../../src/services/admin/usersApi', () => ({ fetchUsers: vi.fn() }));
vi.mock('../../../../src/services/admin/projectsApi', () => ({ fetchAdminProjects: vi.fn() }));

async function renderLoaded() {
  const { result } = renderHook(() => useAuditLogListPresenter(), { wrapper: createWrapper() });
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useAuditLogListPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchAuditLogs).mockResolvedValue([AUDIT_LOG]);
    vi.mocked(fetchUsers).mockResolvedValue([ADMIN_USER]);
    vi.mocked(fetchAdminProjects).mockResolvedValue([ADMIN_PROJECT, ARCHIVED_PROJECT]);
  });

  it('既定では絞り込まずに読み込み、表の行を作る', async () => {
    const result = await renderLoaded();

    expect(fetchAuditLogs).toHaveBeenCalledWith({}, undefined);
    expect(result.current.viewProps.showResults).toBe(true);
    expect(result.current.viewProps.rows).toEqual([
      {
        id: 120,
        createdAt: expect.stringMatching(/^2026-11-2\d \d{2}:00:00$/),
        user: '管理者（admin）',
        action: 'プロジェクトの変更',
        project: 'サンプルプロジェクト',
        target: 'プロジェクト #1',
        detail: 'features: {image: true}',
      },
    ]);
    // 返った行が 100 行より少ないので、「さらに読み込む」は出さない
    expect(result.current.viewProps.canLoadMore).toBe(false);
  });

  it('プロジェクト・対象・内容がないときは空にする', async () => {
    vi.mocked(fetchAuditLogs).mockResolvedValue([
      auditLog({
        action: 'auth.login',
        display_name: null,
        login_id: 'guest',
        project_id: null,
        project_name: null,
        target_type: null,
        target_id: null,
        detail: {},
      }),
    ]);
    const result = await renderLoaded();

    expect(result.current.viewProps.rows[0]).toMatchObject({
      user: 'guest',
      action: 'ログイン',
      project: '',
      target: '',
      detail: '',
    });
  });

  it('絞り込みの選択肢：期間、ユーザー・プロジェクト（API の一覧）、操作の種類', async () => {
    const result = await renderLoaded();
    await waitFor(() => expect(result.current.viewProps.project.options).toHaveLength(3));

    const { period, user, actionCategory, project } = result.current.viewProps;
    expect(period.value).toBe('all');
    expect(period.options.map((option) => option.label)).toEqual([
      'すべて',
      '今月',
      '先月',
      '期間を指定',
    ]);
    expect(period.showDates).toBe(false);
    expect(user.options).toEqual([
      { value: '', label: 'すべて' },
      { value: '2', label: '山田（yamada）' },
    ]);
    expect(actionCategory.options.map((option) => option.label)).toEqual([
      'すべて',
      'ログイン',
      '管理',
      'チャット',
      'RAG',
      '画像生成',
      '画像検索',
      '3D モデル',
      '効果音',
      'ボイス',
    ]);
    // アーカイブしたプロジェクトも選べる
    expect(project.options.map((option) => option.label)).toEqual([
      'すべて',
      ADMIN_PROJECT.name,
      ARCHIVED_PROJECT.name,
    ]);
  });

  it('100 行返ったら「さらに読み込む」を出し、最後の行の ID より前を読み足す', async () => {
    vi.mocked(fetchAuditLogs)
      .mockResolvedValueOnce(auditLogs(300, 100))
      .mockResolvedValueOnce(auditLogs(200, 30));
    const result = await renderLoaded();
    expect(result.current.viewProps.canLoadMore).toBe(true);

    act(() => result.current.viewProps.onLoadMore());

    await waitFor(() => expect(result.current.viewProps.rows).toHaveLength(130));
    expect(fetchAuditLogs).toHaveBeenLastCalledWith({}, 201);
    expect(result.current.viewProps.rows[100].id).toBe(200);
    // 2回目は 100 行より少ないので、それ以上は出さない
    expect(result.current.viewProps.canLoadMore).toBe(false);
  });

  it('絞り込みを変えたら、その絞り込みで最初から読み込み直す', async () => {
    vi.mocked(fetchAuditLogs).mockResolvedValueOnce(auditLogs(300, 100));
    const result = await renderLoaded();
    act(() => result.current.viewProps.onLoadMore());
    await waitFor(() => expect(fetchAuditLogs).toHaveBeenCalledTimes(2));
    vi.mocked(fetchAuditLogs).mockResolvedValue([auditLog({ id: 5, action: 'chat.message.send' })]);

    act(() => result.current.viewProps.user.onChange('2'));
    act(() => result.current.viewProps.actionCategory.onChange('chat.'));
    act(() => result.current.viewProps.project.onChange('1'));

    await waitFor(() => expect(result.current.viewProps.rows.map((row) => row.id)).toEqual([5]));
    expect(fetchAuditLogs).toHaveBeenLastCalledWith(
      { userId: 2, action: 'chat.', projectId: 1 },
      undefined,
    );
    expect(result.current.viewProps.rows[0].action).toBe('チャットの送信');
  });

  it('期間（今月）を選ぶと、ブラウザのタイムゾーンの今月の from・to で読み込む', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.period.onChange('thisMonth'));

    await waitFor(() =>
      expect(fetchAuditLogs).toHaveBeenLastCalledWith(thisMonthRange(new Date()), undefined),
    );
  });

  it('「期間を指定」では、今月の初めの日から今日までを入れ、日付を変えたら読み込み直す', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.period.onChange('custom'));
    expect(result.current.viewProps.period.showDates).toBe(true);
    expect(result.current.viewProps.period.startDate).toMatch(/^\d{4}-\d{2}-01$/);

    act(() => result.current.viewProps.period.onStartDateChange('2026-10-01'));
    act(() => result.current.viewProps.period.onEndDateChange('2026-10-31'));

    const expected = customRange('2026-10-01', '2026-10-31');
    if (!expected.ok || !expected.range) throw new Error('期間を作れませんでした');
    await waitFor(() => expect(fetchAuditLogs).toHaveBeenLastCalledWith(expected.range, undefined));
  });

  it('期間の入力にエラーがあるときは、送らずに入力欄の近くにエラーを出す', async () => {
    const result = await renderLoaded();
    act(() => result.current.viewProps.period.onChange('custom'));
    await waitFor(() => expect(result.current.viewProps.status).toBeNull());
    const calls = vi.mocked(fetchAuditLogs).mock.calls.length;

    // 2つの入力を1回の描画で変える（途中の正しい期間で読み込まないように）
    act(() => {
      result.current.viewProps.period.onStartDateChange('2026-11-02');
      result.current.viewProps.period.onEndDateChange('2026-11-01');
    });

    expect(result.current.viewProps.showResults).toBe(false);
    expect(result.current.viewProps.period.endDateError).toBe(
      '終わりの日付は、始まりの日付と同じかあとにしてください',
    );
    expect(result.current.viewProps.period.startDateError).toBeNull();

    act(() => result.current.viewProps.period.onEndDateChange('2028-01-01'));
    expect(result.current.viewProps.period.endDateError).toBe('期間は 400 日以内にしてください');
    expect(fetchAuditLogs).toHaveBeenCalledTimes(calls);
  });

  it('「再読み込み」で取り直す', async () => {
    const result = await renderLoaded();
    vi.mocked(fetchAuditLogs).mockResolvedValue([auditLog({ id: 121 }), AUDIT_LOG]);

    act(() => result.current.viewProps.onReload());

    await waitFor(() =>
      expect(result.current.viewProps.rows.map((row) => row.id)).toEqual([121, 120]),
    );
  });

  it('読み込めないときはエラーを渡す（403 は権限がない旨）', async () => {
    vi.mocked(fetchAuditLogs).mockRejectedValue(new ApiError(403, 'forbidden', undefined));
    const { result } = renderHook(() => useAuditLogListPresenter(), { wrapper: createWrapper() });

    await waitFor(() =>
      expect(result.current.viewProps.status).toEqual({
        kind: 'error',
        message: 'この操作をする権限がありません',
      }),
    );
  });

  it('「さらに読み込む」に失敗したときは、読み込めた行を残してエラーを渡す', async () => {
    vi.mocked(fetchAuditLogs)
      .mockResolvedValueOnce(auditLogs(300, 100))
      .mockRejectedValueOnce(new TypeError('failed'));
    const result = await renderLoaded();

    act(() => result.current.viewProps.onLoadMore());

    await waitFor(() =>
      expect(result.current.viewProps.errorMessage).toBe(
        '操作ログを読み込めませんでした（サーバーに接続できませんでした）',
      ),
    );
    expect(result.current.viewProps.status).toBeNull();
    expect(result.current.viewProps.rows).toHaveLength(100);
  });
});
