import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useAuth } from '../../../../src/contexts/AuthContext';
import { useProjectCreateDialogPresenter } from '../../../../src/pages/admin/projects/useProjectCreateDialogPresenter';
import { createProject } from '../../../../src/services/admin/projectsApi';
import { ADMIN_PROJECT } from '../../../helpers/adminFixtures';
import { ADMIN_ME } from '../../../helpers/mockApi';
import { authValue } from '../../../helpers/mockAuth';
import { createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/projectsApi', () => ({ createProject: vi.fn() }));
vi.mock('../../../../src/contexts/AuthContext', () => ({ useAuth: vi.fn() }));

const auth = authValue({ status: 'authenticated', ...ADMIN_ME });

function renderPresenter() {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  const { result } = renderHook(() => useProjectCreateDialogPresenter({ onClose, onCreated }), {
    wrapper: createWrapper(),
  });
  return { result, onClose, onCreated };
}

describe('useProjectCreateDialogPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue(auth);
  });

  it('有効な機能は、既定ですべて外れている', () => {
    const { result } = renderPresenter();
    expect(result.current.viewProps.features.map((f) => f.checked)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it('名称が空・説明が長すぎるときは、送らずに入力欄ごとのエラーを渡す', () => {
    const { result } = renderPresenter();
    act(() => result.current.viewProps.onDescriptionChange('a'.repeat(1001)));

    act(() => result.current.viewProps.onSubmit());

    expect(result.current.viewProps.fieldErrors).toEqual({
      name: '名称を入力してください',
      description: '説明は1000文字以内にしてください',
    });
    expect(createProject).not.toHaveBeenCalled();
  });

  it('送信すると作成し、一覧と自分の情報を取り直して、onCreated を呼ぶ', async () => {
    vi.mocked(createProject).mockResolvedValue(ADMIN_PROJECT);
    const { result, onCreated } = renderPresenter();
    act(() => result.current.viewProps.onNameChange('サンプルプロジェクト'));
    act(() => result.current.viewProps.onDescriptionChange('説明'));
    act(() => result.current.viewProps.onFeatureChange('chat', true));

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(ADMIN_PROJECT));
    expect(vi.mocked(createProject).mock.calls[0][0]).toEqual({
      name: 'サンプルプロジェクト',
      description: '説明',
      features: {
        chat: true,
        image: false,
        rag: false,
        image_search: false,
        model3d: false,
        sound: false,
        voice: false,
      },
    });
    expect(auth.refreshMe).toHaveBeenCalled();
  });

  it('409 のときは、API のメッセージを渡す', async () => {
    vi.mocked(createProject).mockRejectedValue(
      new ApiError(409, 'x', { detail: 'このプロジェクト名はすでに使われています' }),
    );
    const { result, onCreated } = renderPresenter();
    act(() => result.current.viewProps.onNameChange('サンプルプロジェクト'));

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() =>
      expect(result.current.viewProps.errorMessage).toBe(
        'このプロジェクト名はすでに使われています',
      ),
    );
    expect(onCreated).not.toHaveBeenCalled();
  });
});
