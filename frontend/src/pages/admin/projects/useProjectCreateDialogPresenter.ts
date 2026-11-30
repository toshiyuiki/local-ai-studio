import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../contexts/AuthContext';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import { createProject } from '../../../services/admin/projectsApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type {
  AdminProject,
  AdminProjectCreateRequest,
  ProjectFeatures,
} from '../../../services/admin/types';
import {
  collectErrors,
  hasErrors,
  validateDescription,
  validateProjectName,
  type FieldErrors,
} from '../../../services/admin/validation';
import { NO_FEATURES, toFeatureCheckboxes } from './projectForm';
import type { ProjectCreateDialogViewProps, ProjectFormField } from './ProjectCreateDialogView';

type Options = {
  /** 閉じる（キャンセル・Esc キー） */
  onClose: () => void;
  /** 追加できたとき */
  onCreated: (project: AdminProject) => void;
};

// プロジェクトの追加のダイアログの Presenter（11_screen_user_project.md の「6.」）
export function useProjectCreateDialogPresenter({ onClose, onCreated }: Options): {
  viewProps: ProjectCreateDialogViewProps;
} {
  const queryClient = useQueryClient();
  const { refreshMe } = useAuth();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [features, setFeatures] = useState<ProjectFeatures>(NO_FEATURES);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<ProjectFormField>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: createProject,
    onSuccess: (project) => {
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.projects });
      // ヘッダーのプロジェクトの一覧を最新にする（11_screen_user_project.md の「2.」）
      void refreshMe();
      onCreated(project);
    },
    onError: (error) => setErrorMessage(toMutationErrorMessage(error, '追加')),
  });

  function submit() {
    if (mutation.isPending) return;
    const errors = collectErrors<ProjectFormField>({
      name: validateProjectName(name),
      description: validateDescription(description),
    });
    setFieldErrors(errors);
    if (hasErrors(errors)) return;
    setErrorMessage(null);
    const body: AdminProjectCreateRequest = { name, description, features };
    mutation.mutate(body);
  }

  return {
    viewProps: {
      name,
      description,
      features: toFeatureCheckboxes(features),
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
      onFeatureChange: (key, value) => setFeatures((current) => ({ ...current, [key]: value })),
      onSubmit: submit,
      // 送信中は閉じない
      onCancel: () => {
        if (!mutation.isPending) onClose();
      },
    },
  };
}
