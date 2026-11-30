import UserCreateDialog from './UserCreateDialog';
import UserListView from './UserListView';
import { useUserListPresenter } from './useUserListPresenter';

// ユーザーの一覧（/admin/users）
export default function UserListPage() {
  const { viewProps, createDialogOpen, closeCreateDialog, handleCreated } = useUserListPresenter();
  return (
    <>
      <UserListView {...viewProps} />
      {createDialogOpen && (
        <UserCreateDialog onClose={closeCreateDialog} onCreated={handleCreated} />
      )}
    </>
  );
}
