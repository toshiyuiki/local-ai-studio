import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { validateTitle } from '../../services/conversation/validation';
import { conversationKindApi } from '../../services/conversation/conversationKinds';
import { toMutationErrorMessage } from '../../services/conversation/conversationModel';
import type { ConversationKind } from '../../services/conversation/types';
import type { ConversationRenameDialogViewProps } from './ConversationRenameDialogView';

type Options = {
  /** 会話の種類（チャット・RAG） */
  kind: ConversationKind;
  projectId: number;
  conversationId: number;
  /** 今のタイトル（ないときは空文字） */
  initialTitle: string;
  /** 閉じる（キャンセル・Esc キー・保存できたとき） */
  onClose: () => void;
};

// 会話のタイトルの変更のダイアログの Presenter（12_screen_chat.md の「3.」。RAG も同じ）。
// 保存したら、会話の一覧と内容を取り直す
export function useConversationRenameDialogPresenter({
  kind,
  projectId,
  conversationId,
  initialTitle,
  onClose,
}: Options): { viewProps: ConversationRenameDialogViewProps } {
  const queryClient = useQueryClient();
  const api = conversationKindApi(kind);
  const [title, setTitle] = useState(initialTitle);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (value: string) => api.updateConversationTitle(projectId, conversationId, value),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: api.queryKeys.conversations(projectId) }),
        queryClient.invalidateQueries({
          queryKey: api.queryKeys.conversation(projectId, conversationId),
        }),
      ]);
      onClose();
    },
    onError: (error) => setErrorMessage(toMutationErrorMessage(error, '保存')),
  });

  function submit() {
    if (mutation.isPending) return;
    const error = validateTitle(title);
    setTitleError(error);
    if (error) return;
    setErrorMessage(null);
    mutation.mutate(title);
  }

  return {
    viewProps: {
      title,
      titleError,
      errorMessage,
      submitting: mutation.isPending,
      onTitleChange: (value) => {
        setTitle(value);
        setTitleError(null);
      },
      onSubmit: submit,
      // 送信中は閉じない
      onCancel: () => {
        if (!mutation.isPending) onClose();
      },
    },
  };
}
