import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useImageLibraryListPresenter } from '../../../../src/pages/admin/image-libraries/useImageLibraryListPresenter';
import { fetchImageLibraries } from '../../../../src/services/admin/imageLibrariesApi';
import { formatDateTime } from '../../../../src/services/text/dateTime';
import { ARCHIVED_IMAGE_LIBRARY, IMAGE_LIBRARY } from '../../../helpers/adminFixtures';
import { createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/imageLibrariesApi', () => ({
  fetchImageLibraries: vi.fn(),
}));

const navigate = vi.fn();
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  useNavigate: () => navigate,
}));

async function renderLoaded() {
  const { result } = renderHook(() => useImageLibraryListPresenter(), {
    wrapper: createWrapper(),
  });
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useImageLibraryListPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchImageLibraries).mockResolvedValue([IMAGE_LIBRARY, ARCHIVED_IMAGE_LIBRARY]);
  });

  it('アーカイブしていない画像ライブラリを、画像数・割り当てたプロジェクト数と並べる', async () => {
    const result = await renderLoaded();

    expect(result.current.viewProps.rows).toEqual([
      {
        id: 1,
        name: 'キャラクター資料',
        imageCount: 24,
        projectCount: 1,
        status: '利用中',
        createdAt: formatDateTime(IMAGE_LIBRARY.created_at),
        detailPath: '/admin/image-libraries/1',
      },
    ]);
  });

  it('「アーカイブ済みも表示する」で、アーカイブしたものも並べる', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.onIncludeArchivedChange(true));

    expect(result.current.viewProps.rows.map((row) => [row.name, row.status])).toEqual([
      ['キャラクター資料', '利用中'],
      ['古い資料', 'アーカイブ済み'],
    ]);
  });

  it('追加のダイアログを開閉し、追加できたら作った画像ライブラリの詳細へ移る', async () => {
    const result = await renderLoaded();

    act(() => result.current.viewProps.onAdd());
    expect(result.current.createDialogOpen).toBe(true);
    act(() => result.current.closeCreateDialog());
    expect(result.current.createDialogOpen).toBe(false);

    act(() => result.current.handleCreated({ ...IMAGE_LIBRARY, id: 9 }));
    expect(navigate).toHaveBeenCalledWith('/admin/image-libraries/9');
  });
});
