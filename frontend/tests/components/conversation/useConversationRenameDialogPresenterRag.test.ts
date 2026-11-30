import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useConversationRenameDialogPresenter } from '../../../src/components/conversation/useConversationRenameDialogPresenter';
import { updateRagConversationTitle } from '../../../src/services/rag/ragApi';
import { createTestQueryClient, createWrapper } from '../../helpers/queryClient';
import { ragConversation } from '../../helpers/ragStream';

vi.mock('../../../src/services/rag/ragApi', () => ({ updateRagConversationTitle: vi.fn() }));

describe('useConversationRenameDialogPresenter（RAG）', () => {
  it('RAG の会話のタイトルを変え、RAG の会話の一覧と内容を取り直す', async () => {
    vi.mocked(updateRagConversationTitle).mockResolvedValue(ragConversation(20, '新しい名前'));
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const onClose = vi.fn();
    const { result } = renderHook(
      () =>
        useConversationRenameDialogPresenter({
          kind: 'rag',
          projectId: 1,
          conversationId: 20,
          initialTitle: '締め日',
          onClose,
        }),
      { wrapper: createWrapper({}, queryClient) },
    );

    act(() => result.current.viewProps.onTitleChange('新しい名前'));
    act(() => result.current.viewProps.onSubmit());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(updateRagConversationTitle).toHaveBeenCalledWith(1, 20, '新しい名前');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['rag', 1, 'conversations'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['rag', 1, 'conversation', 20] });
  });
});
