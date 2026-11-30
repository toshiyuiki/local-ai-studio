import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/api/client';
import { useConversationRenameDialogPresenter } from '../../../src/components/conversation/useConversationRenameDialogPresenter';
import { updateConversationTitle } from '../../../src/services/chat/chatApi';
import { conversation } from '../../helpers/chatStream';
import { createTestQueryClient, createWrapper } from '../../helpers/queryClient';

vi.mock('../../../src/services/chat/chatApi', () => ({ updateConversationTitle: vi.fn() }));

function renderPresenter(initialTitle = 'Docker') {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const onClose = vi.fn();
  const { result } = renderHook(
    () =>
      useConversationRenameDialogPresenter({
        kind: 'chat',
        projectId: 1,
        conversationId: 10,
        initialTitle,
        onClose,
      }),
    { wrapper: createWrapper({}, queryClient) },
  );
  return { result, invalidate, onClose };
}

describe('useConversationRenameDialogPresenter', () => {
  beforeEach(() => {
    vi.mocked(updateConversationTitle).mockReset();
  });

  it('保存すると PATCH を呼び、会話の一覧と内容を取り直して閉じる', async () => {
    vi.mocked(updateConversationTitle).mockResolvedValue(conversation(10, '新しい名前'));
    const { result, invalidate, onClose } = renderPresenter();

    expect(result.current.viewProps.title).toBe('Docker');
    act(() => result.current.viewProps.onTitleChange('新しい名前'));
    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(updateConversationTitle).toHaveBeenCalledWith(1, 10, '新しい名前');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['chat', 1, 'conversations'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['chat', 1, 'conversation', 10] });
  });

  it('タイトルが空・100 文字を超えたら、送らずに入力欄の近くにエラーを出す', () => {
    const { result } = renderPresenter('');

    act(() => result.current.viewProps.onSubmit());
    expect(result.current.viewProps.titleError).toBe('タイトルを入力してください');

    act(() => result.current.viewProps.onTitleChange('あ'.repeat(101)));
    act(() => result.current.viewProps.onSubmit());
    expect(result.current.viewProps.titleError).toBe('タイトルは 100 文字以内で入力してください');
    expect(updateConversationTitle).not.toHaveBeenCalled();
  });

  it('失敗したら API のメッセージを出し、閉じない', async () => {
    vi.mocked(updateConversationTitle).mockRejectedValue(
      new ApiError(404, 'x', { detail: '会話が見つかりません' }),
    );
    const { result, onClose } = renderPresenter();

    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(result.current.viewProps.errorMessage).toBe('会話が見つかりません'));
    expect(onClose).not.toHaveBeenCalled();
  });
});
