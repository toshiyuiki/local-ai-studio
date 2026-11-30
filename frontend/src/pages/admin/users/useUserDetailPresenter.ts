import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { useAuth, useAuthenticatedUser } from '../../../contexts/AuthContext';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import { archivedLabel } from '../../../services/admin/format';
import { formatDateTime } from '../../../services/text/dateTime';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type {
  AdminUser,
  AdminUserDetail,
  AdminUserUpdateRequest,
} from '../../../services/admin/types';
import { fetchUser, updateUser } from '../../../services/admin/usersApi';
import { validateDisplayName, validatePassword } from '../../../services/admin/validation';
import { parseRouteId } from '../../../services/routing/routeParams';
import { errorMessage, successMessage, type FormMessage } from '../formMessage';
import { toLoadStatus } from '../loadStatus';
import {
  changedUserFields,
  deactivateConfirmMessage,
  passwordResetConfirmMessage,
  toUserBasicDraft,
  type UserBasicDraft,
} from './userDetailForm';
import type { UserDetailViewProps } from './UserDetailView';

/** 出している確認のダイアログ */
type ConfirmKind = 'deactivate' | 'password' | null;

// ユーザーの詳細・変更の Presenter（11_screen_user_project.md の「5.」）
export function useUserDetailPresenter(): { viewProps: UserDetailViewProps } {
  const params = useParams();
  const userId = parseRouteId(params.userId);
  const { user: me } = useAuthenticatedUser();
  const { refreshMe } = useAuth();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: adminQueryKeys.user(userId ?? 0),
    queryFn: () => fetchUser(userId ?? 0),
    enabled: userId !== null,
  });
  const user = query.data ?? null;
  const isSelf = user !== null && user.id === me.id;

  // 基本の情報の入力（null のときは、サーバーの値をそのまま表示する）
  const [draft, setDraft] = useState<UserBasicDraft | null>(null);
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [basicMessage, setBasicMessage] = useState<FormMessage | null>(null);
  // パスワードの再設定
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordMessage, setPasswordMessage] = useState<FormMessage | null>(null);
  const [confirm, setConfirm] = useState<ConfirmKind>(null);

  /** 変更のあと：詳細に結果を反映し、一覧と詳細を取り直す */
  async function afterUpdate(updated: AdminUser) {
    queryClient.setQueryData<AdminUserDetail>(adminQueryKeys.user(updated.id), (current) =>
      current ? { ...current, ...updated } : current,
    );
    // 自分の表示名を変えたときは、ヘッダーの表示も更新する
    if (updated.id === me.id) void refreshMe();
    // プロジェクトのメンバーの一覧に出る表示名・ロール・状態も取り直す
    void queryClient.invalidateQueries({ queryKey: adminQueryKeys.projects });
    await queryClient.invalidateQueries({ queryKey: adminQueryKeys.users });
  }

  const basicMutation = useMutation({
    mutationFn: (body: AdminUserUpdateRequest) => updateUser(userId ?? 0, body),
    onSuccess: async (updated) => {
      setDraft(null);
      setBasicMessage(successMessage('保存しました'));
      await afterUpdate(updated);
    },
    onError: (error) => setBasicMessage(errorMessage(toMutationErrorMessage(error, '保存'))),
    onSettled: () => setConfirm(null),
  });

  const passwordMutation = useMutation({
    mutationFn: (newPassword: string) => updateUser(userId ?? 0, { password: newPassword }),
    onSuccess: async (updated) => {
      setPassword('');
      setPasswordMessage(successMessage('パスワードを再設定しました'));
      await afterUpdate(updated);
    },
    onError: (error) =>
      setPasswordMessage(errorMessage(toMutationErrorMessage(error, 'パスワードを再設定'))),
    onSettled: () => setConfirm(null),
  });

  const values = draft ?? (user ? toUserBasicDraft(user) : null);
  const changes = user && values ? changedUserFields(user, values) : {};
  const hasChanges = Object.keys(changes).length > 0;

  function updateDraft(patch: Partial<UserBasicDraft>) {
    if (!values) return;
    setDraft({ ...values, ...patch });
    setBasicMessage(null);
  }

  function save() {
    if (!user || !values || basicMutation.isPending || !hasChanges) return;
    const invalid = validateDisplayName(values.displayName);
    setDisplayNameError(invalid);
    if (invalid) return;
    // 無効にするときは、確認してから送る
    if (changes.is_active === false) {
      setConfirm('deactivate');
      return;
    }
    basicMutation.mutate(changes);
  }

  function requestPasswordReset() {
    if (passwordMutation.isPending) return;
    const invalid = validatePassword(password);
    setPasswordError(invalid);
    setPasswordMessage(null);
    if (invalid) return;
    setConfirm('password');
  }

  function confirmProps(): UserDetailViewProps['confirm'] {
    if (!user || confirm === null) return null;
    const cancel = () => setConfirm(null);
    if (confirm === 'deactivate') {
      return {
        title: 'ユーザーを無効にする',
        message: deactivateConfirmMessage(user.display_name),
        confirmLabel: '無効にする',
        danger: true,
        busy: basicMutation.isPending,
        onConfirm: () => basicMutation.mutate(changes),
        onCancel: cancel,
      };
    }
    return {
      title: 'パスワードを再設定する',
      message: passwordResetConfirmMessage(user.display_name),
      confirmLabel: '再設定する',
      busy: passwordMutation.isPending,
      onConfirm: () => passwordMutation.mutate(password),
      onCancel: cancel,
    };
  }

  return {
    viewProps: {
      status: userId === null ? { kind: 'notFound' } : toLoadStatus(query, 'ユーザーの情報'),
      onReload: () => void query.refetch(),
      basic:
        user && values
          ? {
              loginId: user.login_id,
              displayName: values.displayName,
              role: values.role,
              isActive: values.isActive,
              displayNameError,
              canChangeRoleAndStatus: !isSelf,
              canSave: hasChanges && !basicMutation.isPending,
              saving: basicMutation.isPending,
              message: basicMessage,
              onDisplayNameChange: (value) => {
                updateDraft({ displayName: value });
                setDisplayNameError(null);
              },
              onRoleChange: (value) => updateDraft({ role: value }),
              onActiveChange: (value) => updateDraft({ isActive: value }),
              onSave: save,
            }
          : null,
      password:
        user && !isSelf
          ? {
              password,
              error: passwordError,
              submitting: passwordMutation.isPending,
              message: passwordMessage,
              onPasswordChange: (value) => {
                setPassword(value);
                setPasswordError(null);
              },
              onSubmit: requestPasswordReset,
            }
          : null,
      isSelf,
      projects: (user?.projects ?? []).map((project) => ({
        id: project.id,
        name: project.name,
        detailPath: `/admin/projects/${project.id}`,
        status: archivedLabel(project.is_archived),
        joinedAt: formatDateTime(project.joined_at),
      })),
      confirm: confirmProps(),
    },
  };
}
