import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ADMIN_PROJECT, ADMIN_USER } from './helpers/adminFixtures';
import { ADMIN_ME, callsTo, renderApp, stubApi, USER_ME } from './helpers/mockApi';
import { EMPTY_USAGE_REPORT, USAGE_REPORT } from './helpers/usageFixtures';
import { thisMonthRange } from '../src/services/period/period';

// 画面全体のテスト：利用状況の主要な流れ（15_screen_usage_audit.md の「2.」）

/** 今月の期間の問い合わせの項目（絞り込みを足せる） */
function thisMonthQuery(extra: Record<string, string> = {}): string {
  return new URLSearchParams({ ...thisMonthRange(new Date()), ...extra }).toString();
}

describe('利用状況', () => {
  it('管理のメニューから開いて今月の利用状況を表示し、プロジェクトで絞り込む', async () => {
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/users': () => Response.json([ADMIN_USER]),
      'GET /api/admin/projects': () => Response.json([ADMIN_PROJECT]),
      [`GET /api/admin/usage?${thisMonthQuery()}`]: () => Response.json(USAGE_REPORT),
      [`GET /api/admin/usage?${thisMonthQuery({ project_id: '1' })}`]: () =>
        Response.json(EMPTY_USAGE_REPORT),
    });
    renderApp('/admin');

    await userEvent.click(await screen.findByRole('link', { name: '利用状況' }));

    const table = await screen.findByRole('table', { name: '利用状況の一覧' });
    expect(await within(table).findByText('山田太郎（taro）')).toBeInTheDocument();
    expect(within(table).getAllByText('入力 5,400 / 出力 2,100')).toHaveLength(2);
    expect(within(table).getByText('合計')).toBeInTheDocument();

    await userEvent.selectOptions(await screen.findByLabelText('プロジェクト'), '1');

    expect(await screen.findByText('この期間の利用はありません')).toBeInTheDocument();
    expect(
      callsTo(fetchMock, `GET /api/admin/usage?${thisMonthQuery({ project_id: '1' })}`),
    ).toHaveLength(1);
  });

  it('一般ユーザーは、ユーザーメニューから自分の利用状況を開ける（ユーザーの列・絞り込みなし）', async () => {
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(USER_ME),
      [`GET /api/auth/me/usage?${thisMonthQuery()}`]: () => Response.json(USAGE_REPORT),
    });
    renderApp('/account/password');

    await userEvent.click(await screen.findByRole('button', { name: /山田太郎/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: '利用状況' }));

    expect(await screen.findByRole('heading', { name: '自分の利用状況' })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: '利用状況の一覧' });
    expect(await within(table).findByText('サンプルプロジェクト')).toBeInTheDocument();
    expect(within(table).queryByRole('columnheader', { name: 'ユーザー' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('プロジェクト')).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([input]) => String(input).startsWith('/api/admin/'))).toBe(
      false,
    );
  });

  it('一般ユーザーが /admin/usage を開くと権限がない旨を出し、管理者の利用量の API を呼ばない', async () => {
    const fetchMock = stubApi({ 'GET /api/auth/me': () => Response.json(USER_ME) });
    renderApp('/admin/usage');

    expect(await screen.findByText('この画面を表示する権限がありません')).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).startsWith('/api/admin/usage')),
    ).toBe(false);
  });
});
