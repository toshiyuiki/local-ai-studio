import { describe, expect, it } from 'vitest';
import { fetchAdminUsage, fetchMyUsage } from '../../../src/services/usage/usageApi';
import { USAGE_REPORT } from '../../helpers/usageFixtures';
import { stubApi } from '../../helpers/mockApi';

const FROM = '2026-10-31T15:00:00.000Z';
const TO = '2026-11-30T15:00:00.000Z';

describe('usageApi', () => {
  it('管理者の利用量：期間だけを送る（絞り込みがないとき）', async () => {
    const params = new URLSearchParams({ from: FROM, to: TO });
    stubApi({ [`GET /api/admin/usage?${params.toString()}`]: () => Response.json(USAGE_REPORT) });

    await expect(fetchAdminUsage({ from: FROM, to: TO })).resolves.toEqual(USAGE_REPORT);
  });

  it('管理者の利用量：プロジェクト・ユーザーの絞り込みを送る', async () => {
    const params = new URLSearchParams({ from: FROM, to: TO, project_id: '1', user_id: '2' });
    stubApi({ [`GET /api/admin/usage?${params.toString()}`]: () => Response.json(USAGE_REPORT) });

    await expect(fetchAdminUsage({ from: FROM, to: TO, projectId: 1, userId: 2 })).resolves.toEqual(
      USAGE_REPORT,
    );
  });

  it('自分の利用量：期間を送る', async () => {
    const params = new URLSearchParams({ from: FROM, to: TO });
    stubApi({ [`GET /api/auth/me/usage?${params.toString()}`]: () => Response.json(USAGE_REPORT) });

    await expect(fetchMyUsage({ from: FROM, to: TO })).resolves.toEqual(USAGE_REPORT);
  });
});
