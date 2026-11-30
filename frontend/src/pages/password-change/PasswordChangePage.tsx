import PasswordChangeView from './PasswordChangeView';
import { usePasswordChangePresenter } from './usePasswordChangePresenter';

// パスワードの変更画面
export default function PasswordChangePage() {
  const { viewProps } = usePasswordChangePresenter();
  return <PasswordChangeView {...viewProps} />;
}
