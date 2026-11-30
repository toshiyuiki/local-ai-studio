import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import { createImageLibrary } from '../../../services/admin/imageLibrariesApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { ImageLibrary, ImageLibraryCreate } from '../../../services/admin/types';
import {
  collectErrors,
  hasErrors,
  validateDescription,
  validateImageLibraryName,
  type FieldErrors,
} from '../../../services/admin/validation';
import type { ImageLibraryCreateDialogViewProps } from './ImageLibraryCreateDialogView';
import type { ImageLibraryFormField } from './imageLibraryForm';

type Options = {
  /** 閉じる（キャンセル・Esc キー） */
  onClose: () => void;
  /** 追加できたとき */
  onCreated: (library: ImageLibrary) => void;
};

// 画像ライブラリの追加のダイアログの Presenter（16_screen_image_search.md の「3.」。ナレッジと同じ）
export function useImageLibraryCreateDialogPresenter({ onClose, onCreated }: Options): {
  viewProps: ImageLibraryCreateDialogViewProps;
} {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<ImageLibraryFormField>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: createImageLibrary,
    onSuccess: (library) => {
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.imageLibraries });
      onCreated(library);
    },
    onError: (error) => setErrorMessage(toMutationErrorMessage(error, '追加')),
  });

  function submit() {
    if (mutation.isPending) return;
    const errors = collectErrors<ImageLibraryFormField>({
      name: validateImageLibraryName(name),
      description: validateDescription(description),
    });
    setFieldErrors(errors);
    if (hasErrors(errors)) return;
    setErrorMessage(null);
    const body: ImageLibraryCreate = { name, description };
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
