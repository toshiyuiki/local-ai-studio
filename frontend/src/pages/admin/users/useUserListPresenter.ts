import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { activeLabel, roleLabel } from '../../../services/admin/format';
import { formatDateTime } from '../../../services/text/dateTime';
import { adminQueryKeys } from '../../../services/admin/queryKeys';
import type { AdminUser } from '../../../services/admin/types';
import { fetchUsers } from '../../../services/admin/usersApi';
import { toLoadStatus } from '../loadStatus';
import type { UserListViewProps } from './UserListView';

type UserListPresenter = {
  viewProps: UserListViewProps;
  /** 追加のダイアログを開いているか */
  createDialogOpen: boolean;
  /** 追加のダイアログを閉じる（入力は捨てる） */
  closeCreateDialog: () => void;
  /** 追加できたときに呼ぶ */
  handleCreated: (user: AdminUser) => void;
};

// ユーザーの一覧の Presenter（11_screen_user_project.md の「5.」）
export function useUserListPresenter(): UserListPresenter {
  const query = useQuery({ queryKey: adminQueryKeys.users, queryFn: fetchUsers });
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  return {
    viewProps: {
      status: toLoadStatus(query, 'ユーザーの一覧'),
      rows: (query.data ?? []).map((user) => ({
        id: user.id,
        loginId: user.login_id,
        displayName: user.display_name,
        role: roleLabel(user.role),
        status: activeLabel(user.is_active),
        createdAt: formatDateTime(user.created_at),
        detailPath: `/admin/users/${user.id}`,
      })),
      message,
      onReload: () => void query.refetch(),
      onAdd: () => {
        setMessage(null);
        setCreateDialogOpen(true);
      },
    },
    createDialogOpen,
    closeCreateDialog: () => setCreateDialogOpen(false),
    handleCreated: (user) => {
      setCreateDialogOpen(false);
      setMessage(`ユーザー「${user.login_id}」を追加しました`);
    },
  };
}
