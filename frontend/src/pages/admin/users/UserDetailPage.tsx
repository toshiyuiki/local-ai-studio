import { useParams } from 'react-router';
import UserDetailView from './UserDetailView';
import { useUserDetailPresenter } from './useUserDetailPresenter';

function UserDetailContent() {
  const { viewProps } = useUserDetailPresenter();
  return <UserDetailView {...viewProps} />;
}

// ユーザーの詳細・変更（/admin/users/:userId）。
// ほかのユーザーの詳細へ移ったときに入力が残らないように、ユーザーごとに作り直す
export default function UserDetailPage() {
  const { userId } = useParams();
  return <UserDetailContent key={userId} />;
}
