import { describe, expect, it } from 'vitest';
import { fetchAuditLogs } from '../../../src/services/admin/auditLogsApi';
import { AUDIT_LOG } from '../../helpers/auditFixtures';
import { stubApi } from '../../helpers/mockApi';

describe('auditLogsApi', () => {
  it('絞り込みがなければ limit=100 だけを送る', async () => {
    stubApi({ 'GET /api/admin/audit-logs?limit=100': () => Response.json([AUDIT_LOG]) });
    await expect(fetchAuditLogs({})).resolves.toEqual([AUDIT_LOG]);
  });

  it('絞り込みと before_id を、問い合わせの項目で送る', async () => {
    const from = '2026-10-31T15:00:00.000Z';
    const to = '2026-11-30T15:00:00.000Z';
    const params = new URLSearchParams({
      from,
      to,
      user_id: '2',
      action: 'admin.',
      project_id: '1',
      before_id: '120',
      limit: '100',
    });
    stubApi({ [`GET /api/admin/audit-logs?${params.toString()}`]: () => Response.json([]) });

    await expect(
      fetchAuditLogs({ from, to, userId: 2, action: 'admin.', projectId: 1 }, 120),
    ).resolves.toEqual([]);
  });
});
