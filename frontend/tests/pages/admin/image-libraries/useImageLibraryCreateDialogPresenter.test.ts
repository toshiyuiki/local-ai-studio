import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useImageLibraryCreateDialogPresenter } from '../../../../src/pages/admin/image-libraries/useImageLibraryCreateDialogPresenter';
import { createImageLibrary } from '../../../../src/services/admin/imageLibrariesApi';
import { IMAGE_LIBRARY } from '../../../helpers/adminFixtures';
import { createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/imageLibrariesApi', () => ({
  createImageLibrary: vi.fn(),
}));

function renderPresenter() {
  const options = { onClose: vi.fn(), onCreated: vi.fn() };
  const { result } = renderHook(() => useImageLibraryCreateDialogPresenter(options), {
    wrapper: createWrapper(),
  });
  return { result, ...options };
}

describe('useImageLibraryCreateDialogPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('名称・説明を送り、追加できたら知らせる', async () => {
    vi.mocked(createImageLibrary).mockResolvedValue(IMAGE_LIBRARY);
    const { result, onCreated } = renderPresenter();

    act(() => result.current.viewProps.onNameChange('キャラクター資料'));
    act(() => result.current.viewProps.onDescriptionChange('説明'));
    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(IMAGE_LIBRARY));
    expect(vi.mocked(createImageLibrary).mock.calls[0][0]).toEqual({
      name: 'キャラクター資料',
      description: '説明',
    });
  });

  it('名称が空・説明が長すぎるときは、送らずに入力欄ごとのエラーを渡す', () => {
    const { result } = renderPresenter();

    act(() => result.current.viewProps.onDescriptionChange('a'.repeat(1001)));
    act(() => result.current.viewProps.onSubmit());

    expect(result.current.viewProps.fieldErrors).toEqual({
      name: '名称を入力してください',
      description: '説明は1000文字以内にしてください',
    });
    expect(createImageLibrary).not.toHaveBeenCalled();
  });

  it('409 のときは、ダイアログの中に API のメッセージを出す', async () => {
    vi.mocked(createImageLibrary).mockRejectedValue(
      new ApiError(409, 'x', { detail: 'この画像ライブラリ名はすでに使われています' }),
    );
    const { result, onCreated } = renderPresenter();

    act(() => result.current.viewProps.onNameChange('キャラクター資料'));
    act(() => result.current.viewProps.onSubmit());

    await waitFor(() =>
      expect(result.current.viewProps.errorMessage).toBe(
        'この画像ライブラリ名はすでに使われています',
      ),
    );
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('キャンセルで閉じる', () => {
    const { result, onClose } = renderPresenter();
    act(() => result.current.viewProps.onCancel());
    expect(onClose).toHaveBeenCalled();
  });
});
