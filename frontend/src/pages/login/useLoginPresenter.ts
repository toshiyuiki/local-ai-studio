import { useState } from 'react';
import { useLocation } from 'react-router';
import { useAuth } from '../../contexts/AuthContext';
import { redirectPath } from '../../services/auth/redirectPath';
import type { LoginViewProps } from './LoginView';
import { SESSION_EXPIRED_MESSAGE, shouldClearPassword, toLoginErrorMessage } from './loginMessages';

type LoginPresenter = {
  /** ログイン中（ログインに成功したときも含む）のときに移る先。ログインしていなければ null */
  redirectTo: string | null;
  viewProps: LoginViewProps;
};

// ログイン画面の Presenter
export function useLoginPresenter(): LoginPresenter {
  const { state, login } = useAuth();
  const location = useLocation();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = loginId !== '' && password !== '' && !submitting;
  const sessionExpired = state.status === 'unauthenticated' && state.reason === 'expired';

  async function submit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await login(loginId, password);
      // 成功したら AuthContext の状態が変わり、redirectTo でもとの画面へ移る
    } catch (e: unknown) {
      setError(toLoginErrorMessage(e));
      if (shouldClearPassword(e)) {
        setPassword('');
      }
      setSubmitting(false);
    }
  }

  return {
    // ログイン中は、もとの画面（なければ /）へ移る
    redirectTo: state.status === 'authenticated' ? redirectPath(location.state) : null,
    viewProps: {
      loginId,
      password,
      submitting,
      canSubmit,
      errorMessage: error,
      // エラーを表示している間は、期限切れのお知らせを出さない
      infoMessage: sessionExpired && !error ? SESSION_EXPIRED_MESSAGE : null,
      onLoginIdChange: setLoginId,
      onPasswordChange: setPassword,
      onSubmit: () => void submit(),
    },
  };
}
