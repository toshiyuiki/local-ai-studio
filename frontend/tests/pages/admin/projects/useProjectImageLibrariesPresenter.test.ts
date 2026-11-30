import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useProjectImageLibrariesPresenter } from '../../../../src/pages/admin/projects/useProjectImageLibrariesPresenter';
import {
  fetchImageLibraries,
  fetchProjectImageLibraries,
  updateProjectImageLibraries,
} from '../../../../src/services/admin/imageLibrariesApi';
import { adminQueryKeys } from '../../../../src/services/admin/queryKeys';
import { projectQueryKeys } from '../../../../src/services/projects/queryKeys';
import {
  ARCHIVED_IMAGE_LIBRARY,
  IMAGE_LIBRARY,
  projectImageLibrary,
} from '../../../helpers/adminFixtures';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/imageLibrariesApi', () => ({
  fetchImageLibraries: vi.fn(),
  fetchProjectImageLibraries: vi.fn(),
  updateProjectImageLibraries: vi.fn(),
}));

/** アーカイブしていない、割り当てていない画像ライブラリ */
const PHOTOS = { ...IMAGE_LIBRARY, id: 3, name: 'あいう写真', project_count: 0 };

async function renderLoaded(imageSearchEnabled = true, client = createTestQueryClient()) {
  const { result } = renderHook(
    () => useProjectImageLibrariesPresenter({ projectId: 1, imageSearchEnabled }),
    { wrapper: createWrapper({}, client) },
  );
  await waitFor(() => expect(result.current.viewProps.status).toBeNull());
  return result;
}

describe('useProjectImageLibrariesPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchImageLibraries).mockResolvedValue([
      IMAGE_LIBRARY,
      ARCHIVED_IMAGE_LIBRARY,
      PHOTOS,
    ]);
    vi.mocked(fetchProjectImageLibraries).mockResolvedValue([
      projectImageLibrary(ARCHIVED_IMAGE_LIBRARY),
      projectImageLibrary(IMAGE_LIBRARY),
    ]);
  });

  it('画像ライブラリを名前の順に並べ、割り当てているものにチェックを付ける', async () => {
    const result = await renderLoaded();

    expect(fetchProjectImageLibraries).toHaveBeenCalledWith(1);
    expect(result.current.viewProps.imageLibraries).toEqual([
      { id: 3, label: 'あいう写真', checked: false },
      { id: 1, label: 'キャラクター資料', checked: true },
      { id: 2, label: '古い資料（アーカイブ済み）', checked: true },
    ]);
    expect(result.current.viewProps.notices).toEqual([]);
    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('画像検索が無効なプロジェクトでは、注意を出す（設定はできる）', async () => {
    const result = await renderLoaded(false);
    expect(result.current.viewProps.notices).toEqual([
      '画像検索が無効のため、メンバーはこの画像ライブラリを使えません',
    ]);
  });

  it('変えたら保存でき、ID の小さい順に PUT し、一覧を取り直してプロジェクトの画面のキャッシュを消す', async () => {
    const client = createTestQueryClient();
    client.setQueryData(projectQueryKeys.detail(1), { id: 1 });
    client.setQueryData(adminQueryKeys.imageLibraries, []);
    vi.mocked(updateProjectImageLibraries).mockResolvedValue([
      projectImageLibrary(IMAGE_LIBRARY),
      projectImageLibrary(PHOTOS),
    ]);
    const result = await renderLoaded(true, client);

    act(() => result.current.viewProps.onChange(3, true));
    act(() => result.current.viewProps.onChange(2, false));
    expect(result.current.viewProps.canSave).toBe(true);
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({ kind: 'success', text: '保存しました' }),
    );
    expect(updateProjectImageLibraries).toHaveBeenCalledWith(1, [1, 3]);
    expect(client.getQueryData(projectQueryKeys.detail(1))).toBeUndefined();
    expect(result.current.viewProps.canSave).toBe(false);
  });

  it('400・409 のときは、API のメッセージを出し、一覧と割り当てを取り直す', async () => {
    vi.mocked(updateProjectImageLibraries).mockRejectedValue(
      new ApiError(400, 'x', {
        detail: 'アーカイブした画像ライブラリは割り当てられません：あいう写真',
      }),
    );
    const result = await renderLoaded();

    act(() => result.current.viewProps.onChange(3, true));
    act(() => result.current.viewProps.onSave());

    await waitFor(() =>
      expect(result.current.viewProps.message).toEqual({
        kind: 'error',
        text: 'アーカイブした画像ライブラリは割り当てられません：あいう写真',
      }),
    );
    await waitFor(() => expect(fetchImageLibraries).toHaveBeenCalledTimes(2));
    expect(fetchProjectImageLibraries).toHaveBeenCalledTimes(2);
  });
});
