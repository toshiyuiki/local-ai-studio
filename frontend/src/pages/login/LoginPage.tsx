import { Navigate } from 'react-router';
import LoginView from './LoginView';
import { useLoginPresenter } from './useLoginPresenter';

// ログイン画面
export default function LoginPage() {
  const { redirectTo, viewProps } = useLoginPresenter();
  if (redirectTo !== null) {
    return <Navigate to={redirectTo} replace />;
  }
  return <LoginView {...viewProps} />;
}
