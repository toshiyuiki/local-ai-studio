import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import type { LoginLocationState } from '../services/auth/redirectPath';
import { useAuth } from './AuthContext';

// ログインしていなければ /login へ移す。ログイン中なら中身を表示する
// 画面側の確認は表示のためだけで、API の権限はサーバーが確かめる
export default function RequireAuth({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();

  if (state.status === 'authenticated') {
    return children;
  }
  // 確認中・接続エラーの表示は App が行うため、ここでは何も出さない
  if (state.status !== 'unauthenticated') {
    return null;
  }

  // ログアウトしたときは、もとの画面へは戻さない
  const loginState: LoginLocationState =
    state.reason === 'logout'
      ? {}
      : { from: `${location.pathname}${location.search}${location.hash}` };
  return <Navigate to="/login" replace state={loginState} />;
}
