import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../src/api/client';
import { useKnowledgeBaseCreateDialogPresenter } from '../../../../src/pages/admin/knowledge-bases/useKnowledgeBaseCreateDialogPresenter';
import { createKnowledgeBase } from '../../../../src/services/admin/knowledgeBasesApi';
import { adminQueryKeys } from '../../../../src/services/admin/queryKeys';
import { KNOWLEDGE_BASE } from '../../../helpers/adminFixtures';
import { createTestQueryClient, createWrapper } from '../../../helpers/queryClient';

vi.mock('../../../../src/services/admin/knowledgeBasesApi', () => ({
  createKnowledgeBase: vi.fn(),
}));

function renderPresenter(client = createTestQueryClient()) {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  const { result } = renderHook(
    () => useKnowledgeBaseCreateDialogPresenter({ onClose, onCreated }),
    { wrapper: createWrapper({}, client) },
  );
  return { result, onClose, onCreated };
}

describe('useKnowledgeBaseCreateDialogPresenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('名称が空・説明が長すぎるときは、送らずに入力欄ごとのエラーを渡す', () => {
    const { result } = renderPresenter();
    act(() => result.current.viewProps.onDescriptionChange('a'.repeat(1001)));

    act(() => result.current.viewProps.onSubmit());

    expect(result.current.viewProps.fieldErrors).toEqual({
      name: '名称を入力してください',
      description: '説明は1000文字以内にしてください',
    });
    expect(createKnowledgeBase).not.toHaveBeenCalled();
  });

  it('入力し直すと、その入力欄のエラーを消す', () => {
    const { result } = renderPresenter();
    act(() => result.current.viewProps.onSubmit());
    act(() => result.current.viewProps.onNameChange('a'));
    expect(result.current.viewProps.fieldErrors.name).toBeUndefined();
  });

  it('送信すると作成し、ナレッジの一覧を取り直して、onCreated を呼ぶ', async () => {
    const client = createTestQueryClient();
    client.setQueryData(adminQueryKeys.knowledgeBases, []);
    vi.mocked(createKnowledgeBase).mockResolvedValue(KNOWLEDGE_BASE);
    const { result, onCreated } = renderPresenter(client);
    act(() => result.current.viewProps.onNameChange('社内規程'));
    act(() => result.current.viewProps.onDescriptionChange('説明'));

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(KNOWLEDGE_BASE));
    expect(vi.mocked(createKnowledgeBase).mock.calls[0][0]).toEqual({
      name: '社内規程',
      description: '説明',
    });
    expect(client.getQueryState(adminQueryKeys.knowledgeBases)?.isInvalidated).toBe(true);
  });

  it('409 のときは、API のメッセージをダイアログの中に出す', async () => {
    vi.mocked(createKnowledgeBase).mockRejectedValue(
      new ApiError(409, 'x', { detail: 'このナレッジ名はすでに使われています' }),
    );
    const { result, onCreated } = renderPresenter();
    act(() => result.current.viewProps.onNameChange('社内規程'));

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() =>
      expect(result.current.viewProps.errorMessage).toBe('このナレッジ名はすでに使われています'),
    );
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('キャンセルで onClose を呼ぶ', () => {
    const { result, onClose } = renderPresenter();
    act(() => result.current.viewProps.onCancel());
    expect(onClose).toHaveBeenCalled();
  });
});
