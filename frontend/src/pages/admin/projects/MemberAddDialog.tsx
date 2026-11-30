import type { ProjectMember } from '../../../services/admin/types';
import MemberAddDialogView from './MemberAddDialogView';
import { useMemberAddDialogPresenter } from './useMemberAddDialogPresenter';

type Props = {
  projectId: number;
  memberUserIds: readonly number[];
  onClose: () => void;
  onAdded: (member: ProjectMember) => void;
};

// メンバーの追加のダイアログ
export default function MemberAddDialog(props: Props) {
  const { viewProps } = useMemberAddDialogPresenter(props);
  return <MemberAddDialogView {...viewProps} />;
}
