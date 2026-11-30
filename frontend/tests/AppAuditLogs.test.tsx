import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ADMIN_USER } from './helpers/adminFixtures';
import { AUDIT_LOG, auditLog } from './helpers/auditFixtures';
import { ADMIN_ME, callsTo, renderApp, stubApi } from './helpers/mockApi';

// 画面全体のテスト：操作ログの主要な流れ（15_screen_usage_audit.md の「3.」）

describe('操作ログ', () => {
  it('管理のメニューから開いて一覧を表示し、操作の種類で絞り込む', async () => {
    const fetchMock = stubApi({
      'GET /api/auth/me': () => Response.json(ADMIN_ME),
      'GET /api/admin/users': () => Response.json([ADMIN_USER]),
      'GET /api/admin/projects': () => Response.json([]),
      'GET /api/admin/audit-logs?limit=100': () => Response.json([AUDIT_LOG]),
      'GET /api/admin/audit-logs?action=auth.&limit=100': () =>
        Response.json([auditLog({ id: 3, action: 'auth.login', detail: {} })]),
    });
    renderApp('/admin');

    await userEvent.click(await screen.findByRole('link', { name: '操作ログ' }));

    const table = await screen.findByRole('table', { name: '操作ログの一覧' });
    expect(await within(table).findByText('プロジェクトの変更')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('操作の種類'), 'auth.');

    expect(await screen.findByRole('cell', { name: 'ログイン' })).toBeInTheDocument();
    expect(screen.queryByRole('cell', { name: 'プロジェクトの変更' })).not.toBeInTheDocument();
    expect(callsTo(fetchMock, 'GET /api/admin/audit-logs?action=auth.&limit=100')).toHaveLength(1);
  });

  it('一般ユーザーには権限がない旨を出し、操作ログの API を呼ばない', async () => {
    const fetchMock = stubApi({
      'GET /api/auth/me': () =>
        Response.json({ ...ADMIN_ME, user: { ...ADMIN_ME.user, role: 'user' } }),
    });
    renderApp('/admin/audit-logs');

    expect(await screen.findByText('この画面を表示する権限がありません')).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).startsWith('/api/admin/audit-logs')),
    ).toBe(false);
  });
});
