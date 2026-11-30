import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useKnowledgeBaseListPresenter } from '../../../../src/pages/admin/knowledge-bases/useKnowledgeBaseListPresenter';
import { fetchKnowledgeBases } from '../../../../src/services/admin/knowledgeBasesApi';
import { ARCHIVED_KNOWLEDGE_BASE, KNOWLEDGE_BASE } from '../../../helpers/adminFixtures';
import { createWrapper } from '../../../helpers/queryClient';

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock('../../../../src/services/admin/knowledgeBasesApi', () => ({
  fetchKnowledgeBases: vi.fn(),
}));
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  useNavigate: () => navigate,
}));

async function renderLoaded() {
  const { result } = renderHook(() => useKnowledgeBaseListPresenter(), {
    wrapper: createWrapper(),
  });
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useKnowledgeBaseListPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchKnowledgeBases).mockResolvedValue([KNOWLEDGE_BASE, ARCHIVED_KNOWLEDGE_BASE]);
  });

  it('既定では、アーカイブしたものを出さない', async () => {
    const result = await renderLoaded();

    expect(result.current.viewProps.includeArchived).toBe(false);
    expect(result.current.viewProps.rows).toEqual([
      expect.objectContaining({
        id: 1,
        name: '社内規程',
        documentCount: 3,
        projectCount: 2,
        status: '利用中',
        detailPath: '/admin/knowledge-bases/1',
      }),
    ]);
  });

  it('「アーカイブ済みも表示する」で、アーカイブしたものも ID の順で出す', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.onIncludeArchivedChange(true));

    expect(result.current.viewProps.rows.map((row) => [row.id, row.status])).toEqual([
      [1, '利用中'],
      [2, 'アーカイブ済み'],
    ]);
  });

  it('追加のダイアログを開閉し、追加できたら作ったナレッジの詳細へ移る', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.onAdd());
    expect(result.current.createDialogOpen).toBe(true);
    act(() => result.current.closeCreateDialog());
    expect(result.current.createDialogOpen).toBe(false);
    act(() => result.current.handleCreated(KNOWLEDGE_BASE));

    expect(navigate).toHaveBeenCalledWith('/admin/knowledge-bases/1');
  });

  it('読み込めないときはエラーを渡す', async () => {
    vi.mocked(fetchKnowledgeBases).mockRejectedValue(new TypeError('failed'));
    const { result } = renderHook(() => useKnowledgeBaseListPresenter(), {
      wrapper: createWrapper(),
    });

    await waitFor(() =>
      expect(result.current.viewProps.status).toEqual({
        kind: 'error',
        message: 'ナレッジの一覧を読み込めませんでした（サーバーに接続できませんでした）',
      }),
    );
  });
});
