import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { AdminUser, AdminUserCreateRequest, UserRole } from '../../../services/admin/types';
import { createUser } from '../../../services/admin/usersApi';
import {
  collectErrors,
  hasErrors,
  validateDisplayName,
  validateLoginId,
  validatePassword,
  type FieldErrors,
} from '../../../services/admin/validation';
import type { UserCreateDialogViewProps, UserCreateField } from './UserCreateDialogView';

type Options = {
  /** 閉じる（キャンセル・Esc キー） */
  onClose: () => void;
  /** 追加できたとき */
  onCreated: (user: AdminUser) => void;
};

// ユーザーの追加のダイアログの Presenter（11_screen_user_project.md の「5.」）
export function useUserCreateDialogPresenter({ onClose, onCreated }: Options): {
  viewProps: UserCreateDialogViewProps;
} {
  const queryClient = useQueryClient();
  const [loginId, setLoginId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('user');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<UserCreateField>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: createUser,
    onSuccess: async (user) => {
      // 一覧を取り直す
      await queryClient.invalidateQueries({ queryKey: adminQueryKeys.users });
      onCreated(user);
    },
    onError: (error) => setErrorMessage(toMutationErrorMessage(error, '追加')),
  });

  /** 入力を変えたら、その入力欄のエラーを消す */
  function change(field: UserCreateField, setter: (value: string) => void) {
    return (value: string) => {
      setter(value);
      setFieldErrors((current) => ({ ...current, [field]: undefined }));
    };
  }

  function submit() {
    if (mutation.isPending) return;
    const errors = collectErrors<UserCreateField>({
      loginId: validateLoginId(loginId),
      displayName: validateDisplayName(displayName),
      password: validatePassword(password),
    });
    setFieldErrors(errors);
    if (hasErrors(errors)) return;
    setErrorMessage(null);
    const body: AdminUserCreateRequest = {
      login_id: loginId,
      display_name: displayName,
      password,
      role,
    };
    mutation.mutate(body);
  }

  return {
    viewProps: {
      loginId,
      displayName,
      password,
      role,
      fieldErrors,
      errorMessage,
      submitting: mutation.isPending,
      onLoginIdChange: change('loginId', setLoginId),
      onDisplayNameChange: change('displayName', setDisplayName),
      onPasswordChange: change('password', setPassword),
      onRoleChange: setRole,
      onSubmit: submit,
      // 送信中は閉じない
      onCancel: () => {
        if (!mutation.isPending) onClose();
      },
    },
  };
}
