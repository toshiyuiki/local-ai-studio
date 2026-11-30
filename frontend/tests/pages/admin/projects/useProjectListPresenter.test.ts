import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useProjectListPresenter } from '../../../../src/pages/admin/projects/useProjectListPresenter';
import { fetchAdminProjects } from '../../../../src/services/admin/projectsApi';
import { ADMIN_PROJECT, ARCHIVED_PROJECT } from '../../../helpers/adminFixtures';
import { createWrapper } from '../../../helpers/queryClient';

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock('../../../../src/services/admin/projectsApi', () => ({ fetchAdminProjects: vi.fn() }));
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  useNavigate: () => navigate,
}));

async function renderLoaded() {
  const { result } = renderHook(() => useProjectListPresenter(), { wrapper: createWrapper() });
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useProjectListPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchAdminProjects).mockResolvedValue([ADMIN_PROJECT, ARCHIVED_PROJECT]);
  });

  it('既定では、アーカイブしたものを出さない', async () => {
    const result = await renderLoaded();

    expect(result.current.viewProps.includeArchived).toBe(false);
    expect(result.current.viewProps.rows).toEqual([
      expect.objectContaining({
        id: 1,
        name: 'サンプルプロジェクト',
        features: 'チャット',
        memberCount: 1,
        status: '利用中',
        detailPath: '/admin/projects/1',
      }),
    ]);
  });

  it('「アーカイブ済みも表示する」で、アーカイブしたものも出す', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.onIncludeArchivedChange(true));

    expect(result.current.viewProps.rows.map((row) => [row.id, row.features, row.status])).toEqual([
      [1, 'チャット', '利用中'],
      [3, 'なし', 'アーカイブ済み'],
    ]);
  });

  it('追加できたら、作ったプロジェクトの詳細へ移る', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.onAdd());
    expect(result.current.createDialogOpen).toBe(true);
    act(() => result.current.handleCreated({ ...ADMIN_PROJECT, id: 7 }));

    expect(navigate).toHaveBeenCalledWith('/admin/projects/7');
  });
});
