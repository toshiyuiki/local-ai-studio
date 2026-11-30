import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toMutationErrorMessage } from '../../../services/admin/errorMessages';
import { addMember } from '../../../services/admin/projectsApi';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { ProjectMember } from '../../../services/admin/types';
import { fetchUsers } from '../../../services/admin/usersApi';
import { toLoadStatus } from '../loadStatus';
import type { MemberAddDialogViewProps } from './MemberAddDialogView';
import { useRefreshAfterProjectChange } from './useRefreshAfterProjectChange';

type Options = {
  projectId: number;
  /** 今のメンバーのユーザーの ID（選択肢から除く） */
  memberUserIds: readonly number[];
  /** 閉じる（キャンセル・Esc キー） */
  onClose: () => void;
  /** 追加できたとき */
  onAdded: (member: ProjectMember) => void;
};

// メンバーの追加のダイアログの Presenter（11_screen_user_project.md の「6.」）。
// まだメンバーでないユーザー（無効なユーザーも含む）を選択肢に出す
export function useMemberAddDialogPresenter({
  projectId,
  memberUserIds,
  onClose,
  onAdded,
}: Options): { viewProps: MemberAddDialogViewProps } {
  const refreshAfterProjectChange = useRefreshAfterProjectChange();
  const usersQuery = useQuery({ queryKey: adminQueryKeys.users, queryFn: fetchUsers });
  const [selectedUserId, setSelectedUserId] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (userId: number) => addMember(projectId, userId),
    onSuccess: async (member) => {
      // メンバー・メンバー数（プロジェクトの一覧と詳細）、ユーザーの詳細、ヘッダーの一覧などを最新にする
      await refreshAfterProjectChange();
      onAdded(member);
    },
    onError: (error) => setErrorMessage(toMutationErrorMessage(error, '追加')),
  });

  const candidates = (usersQuery.data ?? []).filter((user) => !memberUserIds.includes(user.id));

  function submit() {
    if (selectedUserId === '' || mutation.isPending) return;
    setErrorMessage(null);
    mutation.mutate(Number(selectedUserId));
  }

  return {
    viewProps: {
      status: toLoadStatus(usersQuery, 'ユーザーの一覧'),
      options: candidates.map((user) => ({
        value: String(user.id),
        label: `${user.display_name}（${user.login_id}）${user.is_active ? '' : '・無効'}`,
      })),
      selectedUserId,
      errorMessage,
      canSubmit: selectedUserId !== '' && !mutation.isPending,
      submitting: mutation.isPending,
      onSelect: (value) => {
        setSelectedUserId(value);
        setErrorMessage(null);
      },
      onReload: () => void usersQuery.refetch(),
      onSubmit: submit,
      // 送信中は閉じない
      onCancel: () => {
        if (!mutation.isPending) onClose();
      },
    },
  };
}
