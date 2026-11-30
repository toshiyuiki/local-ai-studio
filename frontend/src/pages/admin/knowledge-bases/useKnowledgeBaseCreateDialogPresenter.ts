import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import { createKnowledgeBase } from '../../../services/admin/knowledgeBasesApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { AdminKnowledgeBase, KnowledgeBaseCreateRequest } from '../../../services/admin/types';
import {
  collectErrors,
  hasErrors,
  validateDescription,
  validateKnowledgeBaseName,
  type FieldErrors,
} from '../../../services/admin/validation';
import type { KnowledgeBaseCreateDialogViewProps } from './KnowledgeBaseCreateDialogView';
import type { KnowledgeBaseFormField } from './knowledgeBaseForm';

type Options = {
  /** 閉じる（キャンセル・Esc キー） */
  onClose: () => void;
  /** 追加できたとき */
  onCreated: (knowledgeBase: AdminKnowledgeBase) => void;
};

// ナレッジの追加のダイアログの Presenter（13_screen_rag.md の「2.」）
export function useKnowledgeBaseCreateDialogPresenter({ onClose, onCreated }: Options): {
  viewProps: KnowledgeBaseCreateDialogViewProps;
} {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<KnowledgeBaseFormField>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: createKnowledgeBase,
    onSuccess: (knowledgeBase) => {
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.knowledgeBases });
      onCreated(knowledgeBase);
    },
    onError: (error) => setErrorMessage(toMutationErrorMessage(error, '追加')),
  });

  function submit() {
    if (mutation.isPending) return;
    const errors = collectErrors<KnowledgeBaseFormField>({
      name: validateKnowledgeBaseName(name),
      description: validateDescription(description),
    });
    setFieldErrors(errors);
    if (hasErrors(errors)) return;
    setErrorMessage(null);
    const body: KnowledgeBaseCreateRequest = { name, description };
    mutation.mutate(body);
  }

  return {
    viewProps: {
      name,
      description,
      fieldErrors,
      errorMessage,
      submitting: mutation.isPending,
      onNameChange: (value) => {
        setName(value);
        setFieldErrors((current) => ({ ...current, name: undefined }));
      },
      onDescriptionChange: (value) => {
        setDescription(value);
        setFieldErrors((current) => ({ ...current, description: undefined }));
      },
      onSubmit: submit,
      // 送信中は閉じない
      onCancel: () => {
        if (!mutation.isPending) onClose();
      },
    },
  };
}
